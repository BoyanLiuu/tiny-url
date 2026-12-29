import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/sweep/route";

/**
 * The cron route's authorization. The sweep's own behaviour is tested against
 * the real table in `sweep.db.test.ts`; this file is only about who is allowed
 * to trigger it — which matters more here than on any other route, because
 * this is the one endpoint in the project that DELETES ROWS.
 *
 * The sweep is stubbed so these tests never need a database: an unauthorized
 * request must be refused BEFORE anything is deleted, and asserting that the
 * stub was not called is the clearest way to say so.
 */

const sweep = vi.hoisted(() => vi.fn());
const redis = vi.hoisted(() => ({ get: vi.fn(), incr: vi.fn() }));

vi.mock("@/lib/links/sweep", () => ({ sweepExpiredLinks: sweep }));
vi.mock("@/lib/db/client", () => ({ db: {} }));
vi.mock("@upstash/redis", () => ({ Redis: { fromEnv: () => redis } }));

const SECRET = "s".repeat(32);
const original = process.env.CRON_SECRET;

const call = async (headers: Record<string, string> = {}) => {
  const request = new Request("https://tiny-url.vercel.app/api/cron/sweep", {
    headers,
  });
  return GET(request as never);
};

beforeEach(() => {
  sweep.mockReset();
  sweep.mockResolvedValue({ deleted: 3, at: "2026-06-01T12:00:00.000Z" });
  redis.get.mockReset();
  redis.get.mockResolvedValue("21");
  redis.incr.mockReset();
  process.env.CRON_SECRET = SECRET;
});

afterEach(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

describe("GET /api/cron/sweep", () => {
  it("runs the sweep for Vercel's bearer token and reports the count", async () => {
    const response = await call({ authorization: `Bearer ${SECRET}` });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      deleted: 3,
      at: "2026-06-01T12:00:00.000Z",
    });
    expect(sweep).toHaveBeenCalledOnce();
  });

  it("refuses a request with no token WITHOUT deleting anything", async () => {
    const response = await call();

    expect(response.status).toBe(401);
    // The assertion that matters: refused before the delete, not after.
    expect(sweep).not.toHaveBeenCalled();
  });

  it("refuses a wrong token", async () => {
    const response = await call({ authorization: `Bearer ${"x".repeat(32)}` });

    expect(response.status).toBe(401);
    expect(sweep).not.toHaveBeenCalled();
  });

  it("refuses a token sent without the `Bearer` scheme", async () => {
    // Vercel sends `Bearer <secret>`; a bare secret is a different caller
    // doing something else, and guessing at their intent is how a comparison
    // gets loosened later.
    const response = await call({ authorization: SECRET });

    expect(response.status).toBe(401);
    expect(sweep).not.toHaveBeenCalled();
  });

  it("FAILS CLOSED when the secret is unset", async () => {
    /*
     * The opposite of how `IP_HASH_PEPPER` behaves, deliberately. A missing
     * pepper costs one nullable column; a missing cron secret compared against
     * an absent value would leave an unauthenticated endpoint that deletes
     * rows. 503 rather than 401 because the fault is the deployment's — and a
     * 401 would tell an unauthorized caller that a correct token exists.
     *
     * Mutation check: `if (!expected)` returning instead of throwing makes an
     * unauthenticated request a 200 and passes every other test here.
     */
    delete process.env.CRON_SECRET;

    const response = await call({ authorization: "Bearer anything" });

    expect(response.status).toBe(503);
    expect(sweep).not.toHaveBeenCalled();
  });

  it("does not run twice for one request", async () => {
    await call({ authorization: `Bearer ${SECRET}` });
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("reads Redis once so Upstash does not archive it, and never increments", async () => {
    // INCR here would burn a short code every day.
    await call({ authorization: `Bearer ${SECRET}` });

    expect(redis.get).toHaveBeenCalledExactlyOnceWith("shortener:counter");
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it("still reports the sweep when the Redis keep-alive fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    redis.get.mockRejectedValue(new Error("upstash down"));

    const response = await call({ authorization: `Bearer ${SECRET}` });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      deleted: 3,
      at: "2026-06-01T12:00:00.000Z",
    });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

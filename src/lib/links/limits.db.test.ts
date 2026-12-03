// @vitest-environment node

import "dotenv/config";

import { Redis } from "@upstash/redis";
import { afterAll, describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import {
  ANONYMOUS_PER_MINUTE,
  AUTHENTICATED_PER_MINUTE,
  upstashLimits,
} from "@/lib/links/limits";

/**
 * §8's two Upstash layers, against the real database.
 *
 * A real Redis and not a fake, because what is being tested is whether a
 * sliding window actually refuses the sixth call — which is a property of
 * Upstash's script, not of ours. A fake would be asserting that we can count
 * to five.
 *
 * Every test uses a prefix of its own and deletes its keys, so nothing here
 * touches a window a real visitor is in, and two runs at once cannot refuse
 * each other.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `tiny_url:test:limit:${Date.now().toString(36)}`;

const credentials = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set to " +
        "run the database tests. See .env.example.",
    );
  }
  return { url, token };
};

const prefixes: string[] = [];

/**
 * A limiter on a prefix this file owns, with a window long enough that none of
 * its boundaries falls inside a run.
 *
 * The window is the one thing deliberately unlike production, and the reason
 * is in `limits.ts`: a sliding window weights the previous bucket by elapsed
 * time, so asserting "the sixth is refused" over a couple of seconds of a
 * sixty-second window is a few percent likely to be handed a seventh. The
 * limiter, the script and the refusal are all real; only the span is longer.
 */
const limitsOn = (
  name: string,
  extra: {
    globalCap?: number;
    now?: () => Date;
    window?: NonNullable<Parameters<typeof upstashLimits>[0]>["window"];
  } = {},
) => {
  const prefix = `${run}:${name}`;
  prefixes.push(prefix);
  return upstashLimits({
    ...credentials(),
    prefix,
    window: "1 h",
    ...extra,
  });
};

describe.runIf(ENABLED)("§8's rate limits", () => {
  afterAll(async () => {
    const redis = new Redis(credentials());
    // `@upstash/ratelimit` and the global counter both namespace under the
    // prefix, so one scan per prefix finds everything this file wrote.
    for (const prefix of prefixes) {
      const keys = await redis.keys(`${prefix}*`);
      if (keys.length > 0) await redis.del(...keys);
    }
  });

  it("allows five creates a minute from one address and refuses the sixth", async () => {
    // Step 6's objective, word for word: "the sixth create inside a minute is
    // refused".
    const limits = limitsOn("anon");
    const address = "203.0.113.7";

    for (let attempt = 1; attempt <= ANONYMOUS_PER_MINUTE; attempt += 1) {
      await expect(
        limits.checkAddress(address, false),
        `create ${attempt} of ${ANONYMOUS_PER_MINUTE} should be allowed`,
      ).resolves.toBeUndefined();
    }

    const error = await limits
      .checkAddress(address, false)
      .catch((caught: unknown) => caught);

    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) return;
    expect(error.code).toBe("rate-limited");
    expect(error.status).toBe(429);
    expect(error.message).toContain(String(ANONYMOUS_PER_MINUTE));
  });

  it("counts each address separately", async () => {
    // Otherwise one busy visitor refuses everyone, which is a denial of
    // service rather than a defence against one.
    const limits = limitsOn("perip");

    for (let attempt = 0; attempt < ANONYMOUS_PER_MINUTE; attempt += 1) {
      await limits.checkAddress("198.51.100.1", false);
    }
    await expect(limits.checkAddress("198.51.100.1", false)).rejects.toThrow();

    // A different address still has its whole allowance.
    await expect(
      limits.checkAddress("198.51.100.2", false),
    ).resolves.toBeUndefined();
  });

  it("gives a signed-in caller the larger allowance, on its own window", async () => {
    /*
     * §8: 5 a minute anonymously, 10 authenticated. The two must not share a
     * key — otherwise signing in inherits whatever the anonymous window had
     * already counted against the same address, and the reward for logging in
     * is a refusal.
     */
    const limits = limitsOn("authed");
    const address = "203.0.113.9";

    // Spend the anonymous allowance entirely.
    for (let attempt = 0; attempt < ANONYMOUS_PER_MINUTE; attempt += 1) {
      await limits.checkAddress(address, false);
    }
    await expect(limits.checkAddress(address, false)).rejects.toThrow();

    // The same address, authenticated, starts fresh with the larger one.
    for (let attempt = 0; attempt < AUTHENTICATED_PER_MINUTE; attempt += 1) {
      await expect(
        limits.checkAddress(address, true),
        `authenticated create ${attempt + 1} should be allowed`,
      ).resolves.toBeUndefined();
    }
    await expect(limits.checkAddress(address, true)).rejects.toThrow();
  });

  it("refuses everyone once the global cap is reached, whatever the address", async () => {
    /*
     * §8's circuit breaker. Per-IP limiting does nothing against a script
     * spread over many addresses, which is the case this layer exists for — so
     * the test spends the cap from DIFFERENT addresses, as that script would.
     */
    const limits = limitsOn("global", { globalCap: 3 });

    /*
     * `checkGlobal` READS and `recordCreate` counts, which is the fix for a
     * hole this test did not have: when the check itself incremented, 2 001
     * malformed POSTs from one address ended link creation app-wide for the
     * rest of the UTC day, because a rejected request still spent the budget.
     * So the pairing is what gets exercised — three creates, then a refusal.
     */
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await expect(limits.checkGlobal()).resolves.toBeUndefined();
      await limits.recordCreate();
    }

    const error = await limits.checkGlobal().catch((caught: unknown) => caught);
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) return;
    expect(error.code).toBe("rate-limited");
    // It does not say there is a global ceiling, or how close it is: the
    // caller is usually whoever arrived after the abuser, and the detail is an
    // invitation rather than an explanation.
    expect(error.message).not.toMatch(/global|cap|[0-9]/);
  });

  it("keeps a separate count per UTC day", async () => {
    /*
     * The key carries the date, so yesterday's count cannot bleed into today's
     * even if the expiry is late. UTC rather than the viewer's day because
     * this is a budget for the deployment — a cap rolling over at a different
     * moment per visitor is a different number of creates depending on who
     * asks.
     */
    let today = new Date("2027-05-01T23:59:00.000Z");
    const limits = limitsOn("perday", { globalCap: 1, now: () => today });

    await expect(limits.checkGlobal()).resolves.toBeUndefined();
    await limits.recordCreate();
    await expect(limits.checkGlobal()).rejects.toThrow();

    // One minute later, a new UTC day, a fresh allowance.
    today = new Date("2027-05-02T00:00:00.000Z");
    await expect(limits.checkGlobal()).resolves.toBeUndefined();
  });

  it("does not spend the global budget on a request it refuses", async () => {
    /*
     * The hole directly: a check that counted meant anyone could exhaust the
     * day's cap without ever creating a link. Reading leaves the budget where
     * it was however many times it is asked.
     */
    const limits = limitsOn("nospend", { globalCap: 2 });

    // Ten, not fifty: each one is a real round trip and fifty exceeded
    // vitest's timeout, which proves nothing about the budget.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await expect(limits.checkGlobal()).resolves.toBeUndefined();
    }

    // Still two creates available, after ten checks.
    await limits.recordCreate();
    await expect(limits.checkGlobal()).resolves.toBeUndefined();
    await limits.recordCreate();
    await expect(limits.checkGlobal()).rejects.toThrow();
  });

  it("refuses to build without credentials rather than counting nothing", () => {
    // §8's layers fail CLOSED, unlike Safe Browsing next door: a limiter that
    // cannot count has no idea whether this is the first create of the minute
    // or the five hundredth.
    expect(() => upstashLimits({ url: "", token: "" })).toThrow(
      /UPSTASH_REDIS_REST_URL/,
    );
  });
});

describe.runIf(!ENABLED)("§8's rate limits", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

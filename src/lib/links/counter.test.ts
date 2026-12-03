import { describe, expect, it } from "vitest";

import {
  COUNTER_KEY,
  memoryCounter,
  sequenceCounter,
  upstashCounter,
} from "@/lib/links/counter";

/**
 * The counter's behaviour that needs no network, so it runs in `pnpm check`.
 *
 * Split out of `counter.db.test.ts`, where these two sat behind
 * `TINY_URL_DB_WRITE_TESTS` for no reason: a `COUNTER_KEY` rename or a deleted
 * credentials guard would have shipped green through every default run.
 */

describe("COUNTER_KEY", () => {
  it("is the key §4 specifies, which nothing else may write", () => {
    // Load-bearing: change it and the counter silently starts from zero
    // against a key nobody has used, reissuing every code already handed out.
    expect(COUNTER_KEY).toBe("shortener:counter");
  });
});

describe("upstashCounter", () => {
  it("refuses to build without credentials rather than guessing", () => {
    // §4: if Redis is unavailable, creation stops. A counter that fell back to
    // something local would hand out numbers already issued — the one failure
    // worse than not creating the link at all.
    expect(() => upstashCounter({ url: "", token: "" })).toThrow(
      /UPSTASH_REDIS_REST_URL/,
    );
    expect(() =>
      upstashCounter({ url: "https://example.upstash.io", token: "" }),
    ).toThrow(/UPSTASH_REDIS_REST_TOKEN/);
  });

  it("defaults to the production key, so a test cannot reach it by accident", () => {
    // `key` is injectable only so the counter itself can be tested; leaving it
    // out must give the real key, or production would increment a throwaway.
    expect(() =>
      upstashCounter({ url: "", token: "", key: "tiny_url:test:x" }),
    ).toThrow(/UPSTASH_REDIS_REST_URL/);
  });
});

describe("the test doubles", () => {
  it("memoryCounter counts from 1, like INCR on a missing key", async () => {
    const counter = memoryCounter();
    expect(await counter.next()).toBe(1n);
    expect(await counter.next()).toBe(2n);
  });

  it("memoryCounter can start anywhere", async () => {
    expect(await memoryCounter(500n).next()).toBe(501n);
  });

  it("sequenceCounter hands back exactly what it was given", async () => {
    const counter = sequenceCounter([7n, 7n, 9n]);
    expect(await counter.next()).toBe(7n);
    expect(await counter.next()).toBe(7n);
    expect(await counter.next()).toBe(9n);
  });

  it("sequenceCounter throws rather than repeating past its end", async () => {
    /*
     * The property that made it worth replacing the arithmetic fake it grew
     * out of: a create needing more attempts than the test planned for says
     * so, instead of looping on a value and passing for the wrong reason —
     * which is exactly what the first version did.
     */
    const counter = sequenceCounter([1n]);
    await counter.next();
    await expect(counter.next()).rejects.toThrow(/ran out after 1 values/);
  });
});

// @vitest-environment node

import "dotenv/config";

import { Redis } from "@upstash/redis";
import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { upstashCounter } from "@/lib/links/counter";
import { createLink } from "@/lib/links/service";
import { codeForCounter } from "@/lib/slug";

/**
 * The counter against the real Upstash database — step 4's last clause, "the
 * counter advances".
 *
 * IT NEVER TOUCHES `shortener:counter`. That key is the one thing in the
 * system that must not be rewound: §4's guarantee is that a counter value is
 * handed out once, so incrementing it in a test would burn real codes and
 * resetting it would make every later create collide with links already
 * issued. Every test here passes `upstashCounter` a key of its own and deletes
 * it afterwards.
 *
 * It is the REAL `upstashCounter` being exercised, not a rebuild of it. An
 * earlier version of this file had its own `testCounter` calling `redis.incr`
 * directly, which meant the function that runs in production was never
 * executed by anything — the `key` option exists precisely so it can be.
 *
 * The default run skips all of this (`pnpm check` writes nowhere); the
 * behaviour that needs no network lives in `counter.test.ts`.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";

/** Unique per run, so two runs at once cannot share a key or a slug. */
const run = `tiny_url:test:${Date.now().toString(36)}`;
const K = 2654435761n;

const credentials = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    // Fail with the reason rather than letting `?? ""` through to surface as
    // `Failed to parse URL` from inside the client.
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set to run " +
        "the database tests. See .env.example.",
    );
  }
  return { url, token };
};

/** The real counter, pointed at a key this file owns. */
const counterOn = (key: string) => upstashCounter({ ...credentials(), key });

const keys: string[] = [];
const createdIds: string[] = [];

const keyFor = (name: string) => {
  const key = `${run}:${name}`;
  keys.push(key);
  return key;
};

describe.runIf(ENABLED)("the Upstash counter", () => {
  afterAll(async () => {
    /*
     * Postgres first and in a `finally`, because a Redis error used to orphan
     * the created row: the `del` calls ran before the row was deleted and
     * nothing caught them. A leftover Redis key costs nothing; a leftover row
     * in a shared table is somebody else's problem.
     */
    try {
      if (createdIds.length > 0) {
        await db.link.deleteMany({ where: { id: { in: createdIds } } });
      }
      await db.$disconnect();
    } finally {
      const client = new Redis(credentials());
      for (const key of keys) await client.del(key);
    }
  });

  it("advances, and starts at 1 on a key that does not exist", async () => {
    // `INCR` on a missing key creates it at 1, which is why the first link
    // ever created is counter value 1 and not 0 — and `codeForCounter`
    // refuses 0 for exactly that reason.
    const counter = counterOn(keyFor("advances"));

    expect(await counter.next()).toBe(1n);
    expect(await counter.next()).toBe(2n);
    expect(await counter.next()).toBe(3n);
  });

  it("hands every caller a distinct value under concurrency", async () => {
    /*
     * The property the whole design rests on, and the reason the counter lives
     * in one place rather than in each process: `INCR` is atomic, so twenty
     * simultaneous creates get twenty different numbers. A duplicate here
     * would mean two links issued the same code, and the bijection in
     * `slug.ts` would be beside the point.
     */
    const counter = counterOn(keyFor("concurrent"));
    const values = await Promise.all(
      Array.from({ length: 20 }, () => counter.next()),
    );

    expect(new Set(values).size).toBe(20);
    // Exactly 1..20, so nothing was skipped either.
    expect([...values].sort((a, b) => Number(a - b))).toEqual(
      Array.from({ length: 20 }, (_, index) => BigInt(index + 1)),
    );
  });

  it("creates a link end to end, with a code from the real counter", async () => {
    /*
     * Step 4's objective, whole: a link created through the service, its slug
     * the scramble of a number that came out of Redis, the row readable back
     * from Postgres.
     *
     * THE COUNTER STARTS SOMEWHERE RANDOM. Starting at 1 meant this test
     * always inserted the same slug, so one interrupted run left that row in a
     * shared table and every run afterwards failed permanently — `createLink`
     * would hit the unique violation, retry to counter value 2, and no longer
     * match. `service.db.test.ts` had already learned this; this file had not.
     */
    const key = keyFor("endtoend");
    const client = new Redis(credentials());
    const start = BigInt(Math.floor(Math.random() * 1_000_000) + 1_000_000);
    await client.set(key, start.toString());

    const link = await createLink(
      { url: "https://example.com/end-to-end", clerkUserId: null },
      {
        db,
        counter: counterOn(key),
        scrambleKey: K,
        ownHost: "tiny-url.vercel.app",
        now: () => new Date("2026-12-03T12:00:00.000Z"),
      },
    );
    createdIds.push(link.id);

    expect(link.slug).toBe(codeForCounter(start + 1n, K));
    expect(link.slug).toHaveLength(6);

    const row = await db.link.findUnique({ where: { id: link.id } });
    expect(row?.slug).toBe(link.slug);
    expect(row?.destinationUrl).toBe("https://example.com/end-to-end");
    // Anonymous, so §3's 30-day default applies.
    expect(row?.expiresAt?.toISOString()).toBe("2027-01-02T12:00:00.000Z");
  });

  it("raises 503 rather than a fetch error when the counter cannot be reached", async () => {
    /*
     * §4 and §10: if Redis is unavailable, link creation stops. This is where
     * that becomes a status — without it a store that is down surfaces as
     * `TypeError: fetch failed` from inside the service, and every caller
     * would have to know what a counter is made of to recognise it.
     */
    const unreachable = upstashCounter({
      url: "https://127.0.0.1:1/",
      token: "not-a-token",
      key: "tiny_url:test:unreachable",
    });

    const error = await createLink(
      { url: "https://example.com/unreachable", clerkUserId: null },
      {
        db,
        counter: unreachable,
        scrambleKey: K,
        ownHost: "tiny-url.vercel.app",
      },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as { code?: string }).code).toBe("unavailable");
    expect((error as { status?: number }).status).toBe(503);
    // The reason is kept underneath, for whoever reads the logs.
    expect((error as { cause?: unknown }).cause).toBeDefined();
  });
});

describe.runIf(!ENABLED)("the Upstash counter", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

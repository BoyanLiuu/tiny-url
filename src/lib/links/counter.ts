import { Redis } from "@upstash/redis";

/**
 * The short-code counter. ARCHITECTURE §4.
 *
 * `INCR shortener:counter` in Redis, and §4 is explicit about what that buys
 * and what it costs. It buys one value as the single source of truth, so every
 * writer agrees without coordinating, and only uniqueness matters — a gap in
 * the sequence costs nothing, which is why a failed insert can simply take the
 * next number.
 *
 * It costs availability: §4 and §10 both say that if Redis is unavailable,
 * LINK CREATION STOPS. Random generation could not fail; a counter can,
 * because it lives in another service. That is a deliberate trade for the
 * bijection — see `slug.ts`.
 *
 * WHY THIS IS AN INTERFACE rather than a module that reaches for Redis.
 * §4 asks the create path to survive a counter that *reissued numbers after a
 * failover*, which is only reachable in a test if the counter can be told to
 * repeat itself. A module holding a Redis client cannot be told anything.
 */

/** A source of strictly-increasing-ish values. See the failover note above. */
export type Counter = {
  /** The next value. `1` for the first ever call, matching `INCR`. */
  next: () => Promise<bigint>;
};

/**
 * The Redis key, named once.
 *
 * `shortener:` rather than `tiny-url:` because §4 writes it that way; what
 * matters is that nothing else in the project writes this key. The shared
 * Supabase project has a schema per app for the same reason, and the Upstash
 * database this will point at is tiny-url's alone.
 */
export const COUNTER_KEY = "shortener:counter";

/**
 * The real counter: `INCR shortener:counter` on Upstash. ARCHITECTURE §4.
 *
 * REST and not the `redis://` endpoint, because `@upstash/redis` speaks HTTP
 * and step 11 reads the slug cache from the edge runtime, which has no TCP.
 * One client for both, so there is one place credentials are read.
 *
 * `INCR` IS WHY THE COUNTER CAN BE TRUSTED AND WHY IT CAN FAIL. It is atomic
 * on one key, so every writer agrees without coordinating and two creates can
 * never be handed the same number — that is the guarantee the bijection in
 * `slug.ts` rests on. It also lives in another service, so §4 and §10 both say
 * plainly: if Redis is unavailable, LINK CREATION STOPS. Random generation
 * could not fail; this trade was made for the no-collision guarantee.
 *
 * A FAILURE IS NOT SWALLOWED HERE. Returning a fallback number would be the
 * worst possible answer — a guessed counter value collides with issued codes
 * and the retry burns its three attempts on a store that is still down. It
 * propagates, and `createLink` turns it into §7's `unavailable` / 503, which
 * is §4's "link creation stops" with a status attached.
 *
 * `key` IS INJECTABLE SO THIS FUNCTION CAN BE TESTED AT ALL. Without it a test
 * had to rebuild the counter against a throwaway key, which meant the thing
 * under test was never the thing that runs — the production key may never be
 * incremented by a test, because §4's guarantee is that a counter value is
 * handed out once and a test would burn real codes.
 *
 * EVICTION MUST BE OFF on the database this points at. Upstash drops keys
 * under memory pressure when it is on, and this key is the one that must not
 * be dropped: losing it restarts the count at zero and every new link collides
 * with one already issued until the counter passes them. The step 11 cache
 * keys are fine to lose; this is not.
 */
export const upstashCounter = (
  options: { url?: string; token?: string; key?: string } = {},
): Counter => {
  const url = options.url ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = options.token ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  const key = options.key ?? COUNTER_KEY;

  if (!url || !token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set, or " +
        "no short code can be issued. See .env.example and ARCHITECTURE §4.",
    );
  }

  const redis = new Redis({ url, token });

  return {
    next: async () => {
      const value = await redis.incr(key);

      /*
       * `INCR` returns a number, and a counter past 2^53 would arrive rounded
       * — which is the same silent wrongness `slug.ts` guards against on the
       * multiplication. 9 petabytes of links away, and checked rather than
       * assumed because the failure is a duplicate code rather than an error.
       */
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          `the counter returned ${value}, which is past the safe integer ` +
            `range and can no longer be converted exactly`,
        );
      }

      return BigInt(value);
    },
  };
};

/**
 * A counter in memory, for tests. Counts from 1, like `INCR`.
 *
 * Nothing in production uses this, and nothing in production should — it is
 * per-process, so two workers would each count from 1 and collide immediately.
 */
export const memoryCounter = (start = 0n): Counter => {
  let value = start;
  return {
    next: async () => {
      value += 1n;
      return value;
    },
  };
};

/**
 * A counter that hands back exactly these values, in order.
 *
 * This is how §4's failover case is reached: a store that lost its latest
 * value reissues numbers it has already given away, and a test can only
 * arrange that by saying which numbers.
 *
 * An explicit list rather than the arithmetic this started as. The first
 * version took a "reissue after N, back to M" pair, and the test built on it
 * passed without ever retrying — the arithmetic handed back `0`, whose code
 * was not among the taken ones, so the first attempt simply succeeded. A list
 * cannot hide that: the values a test means are the values it writes.
 *
 * Running past the end throws rather than repeating, so a create that needed
 * more attempts than the test planned for says so instead of looping.
 */
export const sequenceCounter = (values: readonly bigint[]): Counter => {
  let index = 0;
  return {
    next: async () => {
      if (index >= values.length) {
        throw new Error(
          `sequenceCounter ran out after ${values.length} values; the create ` +
            `path asked for more attempts than this test provided`,
        );
      }
      const value = values[index];
      index += 1;
      return value;
    },
  };
};

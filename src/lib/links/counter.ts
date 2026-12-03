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

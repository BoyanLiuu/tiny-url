import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { ApiError } from "@/lib/api/types";

/**
 * The two Upstash layers of §8's abuse defence.
 *
 * §8 names four layers and is explicit that none is deferred, because "this
 * instance is publicly linked with anonymous creation open". Two live here:
 *
 *   - a SLIDING WINDOW PER IP, which stops one script creating in bulk;
 *   - a GLOBAL DAILY CAP, which is the circuit breaker, because per-IP
 *     limiting does nothing against a script spread over many addresses. It
 *     protects the Vercel and Supabase allowances rather than any one user.
 *
 * The other two are elsewhere: Safe Browsing in `safe-browsing.ts`, and the
 * 30-day anonymous ceiling in `service.ts` — which §8 calls the only layer
 * that limits damage from abuse nobody noticed.
 *
 * EVERYTHING HERE FAILS CLOSED, and that is the opposite of Safe Browsing's
 * choice next door. The difference is what the failure costs: a slow Google
 * must not stop link creation, because a destination Google cannot judge is
 * usually fine. But a rate limiter that cannot count has no idea whether this
 * is the first create of the minute or the five hundredth, and on a public
 * endpoint "probably fine" is how the Supabase allowance disappears overnight.
 * Upstash is already a hard dependency of creation via the counter in §4, so
 * failing closed here adds no new way for the product to be unavailable.
 */

/** §8: 5 creates a minute anonymously, 10 authenticated. */
export const ANONYMOUS_PER_MINUTE = 5;
export const AUTHENTICATED_PER_MINUTE = 10;

/**
 * §8's circuit breaker. The number is this project's to choose — §8 says only
 * "bounding total creates across the whole app" — and 2 000 a day is set
 * against what the free tiers survive rather than against expected use: it is
 * two orders of magnitude above anything a personal project does and two
 * orders below anything that threatens the Supabase row count or the Upstash
 * command budget.
 */
export const GLOBAL_DAILY_CAP = 2000;

const DAY_SECONDS = 24 * 60 * 60;

export type Limits = {
  /** Throws `rate-limited` when this address has had its share this minute. */
  checkAddress: (address: string, authenticated: boolean) => Promise<void>;
  /**
   * Throws `rate-limited` when the whole app has already had its share today.
   *
   * READS, NEVER COUNTS. The first version of this incremented, and it was
   * ordered first on the theory that the cheapest check should answer
   * earliest — which handed any single address a way to kill link creation
   * app-wide: 2 001 malformed POSTs from one IP spent the whole day's budget,
   * since a rejected request still counted. §8 calls this layer a circuit
   * breaker against abuse, not a lever for it.
   */
  checkGlobal: () => Promise<void>;
  /**
   * Counts one created link against today's budget.
   *
   * Called AFTER a successful create, so §8's cap bounds "total creates" as
   * written rather than total attempts. It can overshoot by however many
   * creates are in flight at the boundary; a circuit breaker that trips a few
   * links late is doing its job, and the alternative is a transaction across
   * two services.
   */
  recordCreate: () => Promise<void>;
};

/**
 * The credentials, or a refusal.
 *
 * THE GUARD CHECKS THE RESOLVED VALUES, not the environment. The first version
 * put it inside a `credentials()` helper that `options.url ?? credentials()`
 * only called when no option was passed — so an explicitly empty url skipped
 * the check entirely and built a limiter that looked fine and failed at
 * request time. `??` is the right operator (an explicit `""` means "I have
 * none", which is what makes the guard testable); the mistake was where the
 * check lived.
 */
const resolveCredentials = (url?: string, token?: string) => {
  const resolved = {
    url: url ?? process.env.UPSTASH_REDIS_REST_URL,
    token: token ?? process.env.UPSTASH_REDIS_REST_TOKEN,
  };

  if (!resolved.url || !resolved.token) {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set, or " +
        "the create path has no rate limiting — and §8's layers fail closed. " +
        "See .env.example.",
    );
  }

  return { url: resolved.url, token: resolved.token };
};

/**
 * The real limits, on Upstash.
 *
 * `prefix` is injectable for the same reason the counter's key is: these write
 * real keys, and a test must be able to count against its own without
 * spending anyone's budget or inheriting a window from a previous run.
 */
export const upstashLimits = (
  options: {
    url?: string;
    token?: string;
    prefix?: string;
    globalCap?: number;
    now?: () => Date;
    /**
     * The sliding window's length. `"1 m"` in production, per §8.
     *
     * Injectable because a sliding window SLIDES, which makes an exact
     * boundary assertion probabilistic: `@upstash/ratelimit` weights the
     * previous bucket by how far into the current one you are, so a test
     * spending its allowance over a couple of seconds of a sixty-second
     * window crosses a boundary a few percent of the time and is handed one
     * extra allowance. That flaked twice before the cause was found, once
     * blamed on something else entirely.
     *
     * Tests pass a window long enough that no boundary falls inside a run, so
     * they exercise the real limiter deterministically rather than asserting
     * on a race.
     */
    window?: Parameters<typeof Ratelimit.slidingWindow>[1];
  } = {},
): Limits => {
  const { url, token } = resolveCredentials(options.url, options.token);
  const prefix = options.prefix ?? "shortener:limit";
  const cap = options.globalCap ?? GLOBAL_DAILY_CAP;
  const now = options.now ?? (() => new Date());

  const redis = new Redis({ url, token });

  const globalKey = () =>
    `${prefix}:global:${now().toISOString().slice(0, 10)}`;

  /*
   * A sliding window, not a fixed one, and §8 says sliding for a reason worth
   * keeping: a fixed window lets a script send its whole allowance at 10:59:59
   * and the next at 11:00:00, so the limit it actually enforces is double the
   * number written on it, twice a minute.
   *
   * Two limiters because the allowance differs by caller, and they must not
   * share a key — otherwise signing in would inherit whatever the anonymous
   * window had already counted against the same address.
   */
  /*
   * `timeout: 0` IS LOAD-BEARING AND THE DEFAULT IS THE OPPOSITE OF WHAT THIS
   * MODULE PROMISES.
   *
   * `@upstash/ratelimit` defaults `timeout` to 5000ms, and on timeout it
   * resolves `{ success: true, reason: "timeout" }` — it ALLOWS the request.
   * So with the default, a Redis slower than five seconds means unlimited
   * creates, silently, which is precisely the failure the paragraph at the top
   * of this file claims cannot happen. Read out of the package's source after
   * a test flaked: under a loaded parallel suite a call exceeded the timeout,
   * came back `success: true`, and the sixth create of the minute was allowed.
   *
   * At 0 there is no timeout branch, so a Redis that cannot answer rejects,
   * the error reaches the route, and the route answers 503. That is failing
   * closed, and it costs nothing extra: Upstash is already a hard dependency
   * of creation through §4's counter, so there is no new way to be down.
   */
  const limiterOptions = { redis, timeout: 0 } as const;
  const window = options.window ?? "1 m";

  const anonymous = new Ratelimit({
    ...limiterOptions,
    limiter: Ratelimit.slidingWindow(ANONYMOUS_PER_MINUTE, window),
    prefix: `${prefix}:anon`,
  });

  const authenticated = new Ratelimit({
    ...limiterOptions,
    limiter: Ratelimit.slidingWindow(AUTHENTICATED_PER_MINUTE, window),
    prefix: `${prefix}:auth`,
  });

  return {
    checkAddress: async (address, isAuthenticated) => {
      const limiter = isAuthenticated ? authenticated : anonymous;
      const allowance = isAuthenticated
        ? AUTHENTICATED_PER_MINUTE
        : ANONYMOUS_PER_MINUTE;

      const { success, reason } = await limiter.limit(address);

      /*
       * Belt and braces against the default coming back. `timeout: 0` above
       * removes the branch that produces this, but a future version changing
       * its mind would otherwise reinstate "allow on timeout" without a word —
       * and an allowance granted because nothing could be counted is not an
       * allowance.
       */
      if (reason === "timeout") {
        throw new ApiError(
          "unavailable",
          "Couldn’t check the rate limit just now. Try again in a moment.",
        );
      }

      if (!success) {
        throw new ApiError(
          "rate-limited",
          `That is more than ${allowance} links in a minute. Wait a moment.`,
        );
      }
    },

    recordCreate: async () => {
      const key = globalKey();
      const used = await redis.incr(key);
      // The TTL is set on the first create of the day, so the key cleans
      // itself up and nothing has to sweep it.
      if (used === 1) await redis.expire(key, DAY_SECONDS * 2);
    },

    checkGlobal: async () => {
      /*
       * One counter per UTC day. The key carries the date, so yesterday's
       * count cannot bleed into today's even if the TTL is late.
       *
       * UTC and not the viewer's day: this is a budget for the deployment, and
       * a cap that rolled over at a different moment for each visitor would be
       * a different number of creates depending on who asked.
       */
      const used = Number((await redis.get<number>(globalKey())) ?? 0);

      if (used >= cap) {
        /*
         * Deliberately the same message a per-IP refusal gives. The caller is
         * usually not the abuser — they are whoever arrived after one — and
         * telling a stranger the app has a global ceiling, or how close it is
         * to it, is an invitation rather than an explanation.
         */
        throw new ApiError(
          "rate-limited",
          "Too many links are being made right now. Try again in a while.",
        );
      }
    },
  };
};

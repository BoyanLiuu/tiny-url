import { normaliseHost } from "@/lib/links/short-host";
import { isUsableScrambleKey } from "@/lib/slug";

/**
 * The create path's configuration, read from the environment at the boundary.
 *
 * Read here rather than inside `service.ts` so the service takes its
 * dependencies as arguments and a test never has to set an environment
 * variable to exercise it. The route handler calls these and passes the
 * results down.
 */

/**
 * §4's scramble key.
 *
 * VALIDATED HERE, NOT TRUSTED. A key that is even or a multiple of 31 is not
 * coprime with `62^6`, which means the mapping stops being one-to-one and two
 * counter values can produce the same code. That does not fail — it issues
 * duplicate slugs that the unique constraint rejects, so the symptom is
 * creates that mysteriously retry and eventually 503, weeks after the
 * deployment that caused it. Refusing at startup costs one comparison.
 */
export const scrambleKey = (): bigint => {
  const raw = process.env.SCRAMBLE_K?.trim();
  if (!raw) {
    throw new Error(
      "SCRAMBLE_K is not set, so no short code can be issued. See " +
        ".env.example and ARCHITECTURE §4.",
    );
  }

  let key: bigint;
  try {
    key = BigInt(raw);
  } catch {
    throw new Error(`SCRAMBLE_K is not an integer: ${JSON.stringify(raw)}`);
  }

  if (!isUsableScrambleKey(key)) {
    throw new Error(
      "SCRAMBLE_K must be odd and not a multiple of 31, or the scramble is " +
        "not one-to-one and two counter values can collide. See ARCHITECTURE §4.",
    );
  }

  return key;
};

/**
 * The host this deployment answers on, so a destination cannot point back at
 * it and loop forever.
 *
 * `VERCEL_PROJECT_PRODUCTION_URL` is the production domain and is set on every
 * deployment including previews, which is what makes it the right one: a
 * preview checking its own ephemeral hostname would happily shorten a link to
 * production, and §4's loop is about the address people actually visit.
 */
/*
 * NORMALISED THROUGH `normaliseHost`, SO A SCHEME CANNOT DISABLE THE GUARD.
 * This compared the raw variable against a destination's HOST, so a value
 * pasted as `https://tiny.example` — the natural thing to paste into something
 * named for a URL — matched no host at all, and §4's self-reference check
 * silently passed everything. The loop it exists to prevent, reachable by
 * including a scheme.
 */
export const ownHost = (): string =>
  normaliseHost(process.env.NEXT_PUBLIC_SHORT_HOST) ??
  normaliseHost(process.env.VERCEL_PROJECT_PRODUCTION_URL) ??
  "localhost:3101";

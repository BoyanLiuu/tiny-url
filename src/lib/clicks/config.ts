/**
 * The click enrichment's one secret. ARCHITECTURE §3, step 8.
 *
 * Read at the boundary like `links/config.ts`, so `enrichClick` takes the
 * pepper as an argument and no test has to set an environment variable to
 * exercise a hash.
 */

/**
 * A FLOOR OF 32 CHARACTERS, not the recommendation.
 *
 * `openssl rand -hex 32` — what `.env.example` tells you to run — produces 32
 * BYTES as 64 hex characters, comfortably over this. The floor is lower than
 * the recommendation on purpose: it exists to catch `IP_HASH_PEPPER=secret`,
 * not to insist on one generator. 32 characters is ~128 bits even from a
 * hex alphabet, which is past brute force.
 *
 * (An earlier comment here read "32 bytes as hex", which would be 64
 * characters — it described the recommendation while the check implemented the
 * floor.)
 */
const MIN_PEPPER_LENGTH = 32;

/** Warned once per process, not once per click. */
let warned = false;

const warnOnce = (message: string) => {
  if (warned) return;
  warned = true;
  console.warn(message);
};

/**
 * `IP_HASH_PEPPER`, or null when there is no pepper worth using.
 *
 * THIS NEVER THROWS, and the reason is where it is called from: the redirect,
 * the product's only hot path. Both the obvious throws are worse than the null
 * they would replace.
 *
 *   - Throwing inside the `after()` callback would not degrade the hash. That
 *     `catch` is silent, so it would lose the ENTIRE click row — country,
 *     referrer, device, OS and browser along with it. One null column beats
 *     six.
 *   - Throwing where it is actually called, before `after`, would answer 500
 *     to every visitor of every short link. A misconfigured secret is not a
 *     reason to stop redirecting; the redirect is the product and the hash is
 *     a column on a row about it.
 *
 * A PEPPER THAT IS SET AND TOO SHORT IS ALSO NULL, which is the part worth
 * being explicit about. It is NOT used: a brute-forceable pepper writes a
 * column that is reversible while every comment around it promises otherwise,
 * and that is strictly worse than writing nothing. So the weak value is
 * discarded rather than trusted, and the warning says which of the two
 * problems it is.
 *
 * THE WARNING IS THEREFORE THE WHOLE SAFEGUARD, and the cost it is guarding
 * against is invisible and permanent: `ip_hash` is null for every click
 * written meanwhile, and no later deployment can reconstruct it. Step 17's
 * checklist carries this variable for that reason.
 */
export const ipHashPepper = (): string | null => {
  const raw = process.env.IP_HASH_PEPPER?.trim();

  if (!raw) {
    warnOnce(
      "IP_HASH_PEPPER is not set, so clicks are being recorded with no " +
        "ip_hash. Unique visitor counts will be empty for every click " +
        "written until it is, and cannot be back-filled. Generate one with " +
        "`openssl rand -hex 32`. See .env.example and ARCHITECTURE §3.",
    );
    return null;
  }

  if (raw.length < MIN_PEPPER_LENGTH) {
    warnOnce(
      `IP_HASH_PEPPER is ${raw.length} characters and is being IGNORED; at ` +
        `least ${MIN_PEPPER_LENGTH} are required. A short pepper is ` +
        "brute-forceable alongside the ~4 billion IPv4 addresses, so it would " +
        "write a reversible column — which is worse than the empty one you " +
        "are getting instead. Generate one with `openssl rand -hex 32`.",
    );
    return null;
  }

  return raw;
};

/** Resets the once-per-process warning. For tests only. */
export const resetPepperWarning = () => {
  warned = false;
};

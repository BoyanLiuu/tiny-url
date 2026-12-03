/**
 * Counter value to short code. ARCHITECTURE §4.
 *
 *   code = base62((n * SCRAMBLE_K) mod 62^6).padStart(6, "0")
 *
 * THE SCRAMBLE IS A BIJECTION, NOT A HASH, and that is the whole point: two
 * counter values can never produce the same code, where hashing only makes a
 * collision unlikely. `62^6 = 2^6 x 31^6`, so any `K` that is odd and not
 * divisible by 31 is coprime with the modulus and the mapping is one-to-one.
 * `slug.test.ts` asserts that factorisation and the coprimality rather than
 * trusting this comment.
 *
 * WHY SCRAMBLE AT ALL. A raw counter publishes an ordered index of every link
 * on the site: count from 1 and read every destination, including ones
 * strangers created. §4 cites Georgiev and Shmatikov sweeping bit.ly and
 * goo.gl and surfacing live OneDrive files and Maps directions with home
 * addresses in them — against a sequential counter that is not even a sweep,
 * just counting.
 *
 * IT IS OBFUSCATION, NOT SECRECY, and §4 says so plainly: anyone who creates
 * two links of their own holds two counter-to-code pairs and can solve for `K`
 * with modular arithmetic. The bar moves from counting to algebra. That is
 * worth having and not worth trusting, which is why nothing in this design
 * treats a code as unguessable.
 */

/**
 * Digits, then upper, then lower. The order is arbitrary but it is a contract:
 * change it and every code already issued decodes to a different number, which
 * matters the moment anything stores a code rather than deriving it.
 */
const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const BASE = BigInt(ALPHABET.length);

/** §4: uniform-width links from the first one, rather than `/1`, `/2`, `/3`. */
export const CODE_LENGTH = 6;

/** 56 800 235 584 codes. §4's stated capacity. */
export const MODULUS = BASE ** BigInt(CODE_LENGTH);

/**
 * Base62, most significant digit first.
 *
 * Padded with the alphabet's zero, so the string is always `CODE_LENGTH` wide
 * and `decodeBase62` is its exact inverse — a leading `0` carries no value in
 * either direction.
 */
export const encodeBase62 = (value: bigint): string => {
  if (value < 0n)
    throw new RangeError(`cannot encode a negative value: ${value}`);

  let remaining = value;
  let out = "";
  while (remaining > 0n) {
    out = ALPHABET[Number(remaining % BASE)] + out;
    remaining /= BASE;
  }
  return out.padStart(CODE_LENGTH, ALPHABET[0]);
};

/** The inverse of `encodeBase62`. Throws on a character outside the alphabet. */
export const decodeBase62 = (code: string): bigint => {
  let out = 0n;
  for (const character of code) {
    const digit = ALPHABET.indexOf(character);
    if (digit === -1) {
      throw new RangeError(
        `not a base62 character: ${JSON.stringify(character)}`,
      );
    }
    out = out * BASE + BigInt(digit);
  }
  return out;
};

/**
 * The smallest key that actually scrambles.
 *
 * Coprimality alone is not enough, and `K = 1` is the proof: it is odd and not
 * a multiple of 31, so it is a perfectly good bijection — the identity one.
 * Every code would be its counter value in base62, `000001`, `000002`,
 * `000003`, and the enumeration §4 exists to prevent would be restored in
 * full, silently, by a key that passes every mathematical test.
 *
 * `62^5` is the floor, derived from the code rather than picked: a key at
 * least this wide carries into the top digit, so consecutive counters differ
 * somewhere other than the last place. It also admits §4's own example
 * constant, which `2^32` — the first floor tried here — did not.
 */
export const MIN_SCRAMBLE_KEY = MODULUS / BASE;

/**
 * `K` is coprime with `62^6` exactly when it is odd and not a multiple of 31,
 * which is what makes the scramble one-to-one — and it must also be large
 * enough to be worth doing, see above. Exported so the module that reads the
 * environment can refuse a bad value at the boundary instead of issuing
 * legible or colliding codes for weeks.
 */
export const isUsableScrambleKey = (k: bigint): boolean =>
  k >= MIN_SCRAMBLE_KEY && k % 2n === 1n && k % 31n !== 0n;

/**
 * The code for one counter value.
 *
 * `n` is whatever `INCR` returned, so the first ever link is `n = 1`.
 *
 * BIGINT THROUGHOUT, AND NOT BY PREFERENCE. `Number.MAX_SAFE_INTEGER / K` is
 * 3 393 263, so from the 3.4-millionth link onward `n * K` is not
 * representable as a `number` and the product rounds. That is a reachable
 * number of links, and the symptom is not a crash: the codes stay distinct
 * and six characters wide, they are simply no longer the scramble of their
 * counter. Measured — at n = 4 000 005 the exact code is `YMJQaD` and the
 * `number` one is `YMJQaC`. `slug.test.ts` pins both values.
 *
 * Beyond `MODULUS` creates the mapping wraps, and `n` and `n + MODULUS` share
 * a code. That is 56.8 billion links away; the unique constraint and the retry
 * in `service.ts` are what would notice, which is the same backstop that
 * covers a counter reissuing numbers after a failover.
 */
export const codeForCounter = (n: bigint, scrambleKey: bigint): string => {
  /*
   * `< 1n`, not `< 0n`. `INCR` returns 1 for the first ever call, so zero
   * means a counter that did not count — and it maps to `000000`, a code that
   * looks issued and is not. A zero slipping through a counter has already
   * hidden one bug in this project's own test fake.
   */
  if (n < 1n) throw new RangeError(`counter values start at 1: ${n}`);
  if (!isUsableScrambleKey(scrambleKey)) {
    throw new RangeError(
      "SCRAMBLE_K must be at least 62^5, odd, and not a multiple of 31, or " +
        "the scramble is either not one-to-one or not a scramble at all",
    );
  }
  return encodeBase62((n * scrambleKey) % MODULUS);
};

import { describe, expect, it } from "vitest";

import {
  CODE_LENGTH,
  codeForCounter,
  decodeBase62,
  encodeBase62,
  isUsableScrambleKey,
  MIN_SCRAMBLE_KEY,
  MODULUS,
} from "@/lib/slug";

/** §4's own constant. Not a secret — the real one lives in the environment. */
const K = 2654435761n;

describe("base62", () => {
  it("round-trips every value it encodes", () => {
    // Boundaries first, then a spread across the range. `MODULUS - 1n` is the
    // widest value that still fits six characters, which is the one most
    // likely to be off by one.
    const values = [0n, 1n, 61n, 62n, 3843n, 3844n, 123456789n, MODULUS - 1n];

    for (const value of values) {
      expect(decodeBase62(encodeBase62(value))).toBe(value);
    }
  });

  it("pads to a fixed width, so the first link looks like the millionth", () => {
    expect(encodeBase62(0n)).toBe("000000");
    expect(encodeBase62(1n)).toBe("000001");
    expect(encodeBase62(MODULUS - 1n)).toBe("zzzzzz");
    expect(encodeBase62(MODULUS - 1n)).toHaveLength(CODE_LENGTH);
  });

  it("refuses a character outside the alphabet", () => {
    // Base62 has no `+`, `/` or `=`; a base64 code arriving here would
    // otherwise decode to a confident wrong number.
    expect(() => decodeBase62("abc+de")).toThrow(/not a base62 character/);
  });
});

describe("the scramble key rule", () => {
  it("accepts a key coprime with 62^6 and rejects one that is not", () => {
    // §4: `62^6 = 2^6 x 31^6`, so coprime means odd and not a multiple of 31.
    // Asserted here rather than taken on trust from the comment, because the
    // whole no-collisions guarantee rests on this factorisation.
    expect(2n ** 6n * 31n ** 6n).toBe(MODULUS);

    expect(isUsableScrambleKey(K)).toBe(true);
    expect(isUsableScrambleKey(2654435762n)).toBe(false); // even
    expect(isUsableScrambleKey(31n * 2654435761n)).toBe(false); // multiple of 31
    expect(isUsableScrambleKey(0n)).toBe(false);
  });

  it("rejects a key that is coprime and still no scramble at all", () => {
    /*
     * `K = 1` is the trap coprimality alone does not catch: odd, not a
     * multiple of 31, a flawless bijection — the identity. Every code becomes
     * its counter in base62 and §4's whole reason for existing is undone by a
     * key that passes every mathematical test.
     *
     * Checked through `codeForCounter` as well as the predicate, because the
     * predicate being right is no use if the issuing path does not consult it.
     */
    expect(isUsableScrambleKey(1n)).toBe(false);
    expect(isUsableScrambleKey(3n)).toBe(false);
    // §4's own example constant must keep working.
    expect(isUsableScrambleKey(2654435761n)).toBe(true);
    expect(isUsableScrambleKey(MIN_SCRAMBLE_KEY - 1n)).toBe(false);
    expect(isUsableScrambleKey(MIN_SCRAMBLE_KEY + 1n)).toBe(true);

    expect(() => codeForCounter(1n, 1n)).toThrow(/at least 62\^5/);
    // What it would have produced: the counter, legible.
    expect(encodeBase62(1n)).toBe("000001");
  });

  it("refuses a counter value of zero", () => {
    // `INCR` returns 1 first, so 0 means a counter that did not count. It maps
    // to `000000` — a code that looks issued and is not.
    expect(() => codeForCounter(0n, K)).toThrow(/counter values start at 1/);
    expect(() => codeForCounter(-1n, K)).toThrow(/counter values start at 1/);
  });

  it("refuses to issue a code with a key that could collide", () => {
    // The guard is at this boundary on purpose: a bad key does not fail, it
    // quietly issues duplicate codes, and the symptom arrives weeks later as
    // a unique violation nobody can explain.
    expect(() => codeForCounter(1n, 62n)).toThrow(
      /not one-to-one or not a scramble/,
    );
  });
});

describe("codeForCounter", () => {
  it("is six characters for every counter value, including the extremes", () => {
    for (const n of [1n, 2n, 1000n, 123456789n, MODULUS - 1n, MODULUS]) {
      expect(codeForCounter(n, K)).toHaveLength(CODE_LENGTH);
    }
  });

  it("gives consecutive counters unrelated codes", () => {
    // The point of scrambling. If these came out adjacent, counting from 1
    // would read the whole site — the enumeration §4 cites real breaches for.
    const codes = [1n, 2n, 3n, 4n].map((n) => codeForCounter(n, K));
    expect(new Set(codes).size).toBe(4);

    // And it is not the counter in disguise: `000001` would mean no scramble.
    expect(codes[0]).not.toBe("000001");
  });

  it("never repeats a code across a sampled range, which hashing cannot promise", () => {
    // Injectivity is the property the design chose a bijection for, so it is
    // worth sampling rather than asserting on two values: a dense block finds
    // a modulus or padding mistake, and the stride covers the whole range.
    //
    // It does NOT catch a `number` rewrite — measured: zero collisions across
    // this sample with `Number` arithmetic, because the precision it loses is
    // in the low bits and codes stay distinct long after they stop being
    // *correct*. The test below that one is what catches it.
    const counters = new Set<bigint>();
    for (let n = 1n; n <= 20000n; n += 1n) counters.add(n);
    // Past the dense block, or the stride's first value repeats one of it and
    // the test reports a collision against itself.
    for (let n = 20001n; n < MODULUS; n += MODULUS / 5000n) counters.add(n);

    const seen = new Map<string, bigint>();
    for (const n of counters) {
      const code = codeForCounter(n, K);
      const clash = seen.get(code);
      if (clash !== undefined) {
        throw new Error(`${n} and ${clash} both produced ${code}`);
      }
      seen.set(code, n);
    }

    // One code per counter sampled: the sizes agreeing *is* the injectivity.
    expect(seen.size).toBe(counters.size);
    expect(counters.size).toBeGreaterThan(24000);
  });

  it("stays exact past the counter where number arithmetic starts lying", () => {
    /*
     * The one test that would fail a rewrite of `codeForCounter` in `number`.
     *
     * `Number.MAX_SAFE_INTEGER / K` is 3 393 263, so from the 3.4-millionth
     * link onward `n * K` is no longer representable and the product rounds.
     * That is a reachable number of links, not a theoretical one — and the
     * symptom is not a crash or a collision, it is codes that are quietly
     * *wrong*: issued, stored, and no longer the scramble of their counter.
     *
     * Measured both ways. At n = 4 000 005 the exact answer is `YMJQaD` and
     * the `number` answer is `YMJQaC` — adjacent, which is exactly why no
     * collision test finds this.
     */
    expect(codeForCounter(4000005n, K)).toBe("YMJQaD");
    expect(codeForCounter(4007925n, K)).toBe("g31adx");

    // And the arithmetic the golden values came from, so a reader can check
    // them without trusting the comment.
    expect(codeForCounter(4000005n, K)).toBe(
      encodeBase62((4000005n * K) % MODULUS),
    );
  });

  it("decodes back to the scrambled counter, so the code carries the number", () => {
    // Not an API anything calls — it is the evidence that the mapping is
    // arithmetic rather than a hash, and therefore reversible given `K`. §4
    // calls this out as the honest limit of the obfuscation.
    const n = 987654n;
    expect(decodeBase62(codeForCounter(n, K))).toBe((n * K) % MODULUS);
  });

  it("wraps at the modulus rather than widening the code", () => {
    // 56.8 billion creates away. Recorded because the retry in `service.ts`
    // is what covers it, and a test that pins the behaviour is cheaper than
    // rediscovering it then.
    expect(codeForCounter(MODULUS + 7n, K)).toBe(codeForCounter(7n, K));
  });
});

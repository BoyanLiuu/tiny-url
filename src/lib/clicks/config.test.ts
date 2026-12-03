import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ipHashPepper, resetPepperWarning } from "@/lib/clicks/config";

/**
 * The pepper's one decision: a value this module will not use is null, and
 * saying so is a warning rather than a throw. Step 8, ARCHITECTURE §3.
 */

const original = process.env.IP_HASH_PEPPER;

beforeEach(() => {
  resetPepperWarning();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  if (original === undefined) delete process.env.IP_HASH_PEPPER;
  else process.env.IP_HASH_PEPPER = original;
});

describe("ipHashPepper", () => {
  it("returns a long enough pepper", () => {
    process.env.IP_HASH_PEPPER = "f".repeat(64);
    expect(ipHashPepper()).toBe("f".repeat(64));
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("warns and returns null when it is absent", () => {
    delete process.env.IP_HASH_PEPPER;

    expect(ipHashPepper()).toBe(null);
    expect(console.warn).toHaveBeenCalledOnce();
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      "cannot be back-filled",
    );
  });

  it("IGNORES a pepper that is too short, rather than using it", () => {
    /*
     * The decision this file exists to pin. A brute-forceable pepper writes a
     * column that is reversible while §3 promises it is not, so the weak value
     * is discarded — writing nothing is strictly better than writing something
     * misleading.
     *
     * Mutation check: returning `raw` here instead of null passes every other
     * test in the project.
     */
    process.env.IP_HASH_PEPPER = "tooshort";

    expect(ipHashPepper()).toBe(null);
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain("IGNORED");
  });

  it("does not throw on either bad value", () => {
    /*
     * Load-bearing, because this is called on the redirect — the product's
     * only hot path — BEFORE `after()`. A throw here answers 500 to every
     * visitor of every short link, which is a wildly disproportionate response
     * to a missing analytics secret.
     */
    delete process.env.IP_HASH_PEPPER;
    expect(() => ipHashPepper()).not.toThrow();

    process.env.IP_HASH_PEPPER = "x";
    resetPepperWarning();
    expect(() => ipHashPepper()).not.toThrow();
  });

  it("warns once per process, not once per click", () => {
    // This runs on every redirect. A warning per click would be the loudest
    // thing in the log and would make the real one unreadable.
    delete process.env.IP_HASH_PEPPER;

    ipHashPepper();
    ipHashPepper();
    ipHashPepper();

    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("treats whitespace as absent", () => {
    process.env.IP_HASH_PEPPER = "   ";
    expect(ipHashPepper()).toBe(null);
  });
});

import { afterEach, describe, expect, it } from "vitest";

import { ownHost } from "@/lib/links/config";
import { assertValidDestination } from "@/lib/links/validate";

/**
 * `ownHost()` is one half of §4's self-reference guard — `assertValidDestination`
 * compares a destination's HOST against it to refuse a link that points back
 * at us and loops forever.
 *
 * This file exists because of the half that was missing: nothing tested what
 * happens when the environment variable carries a scheme, and a mutation
 * removing the normalisation passed the entire suite.
 */

const keys = [
  "NEXT_PUBLIC_SHORT_HOST",
  "VERCEL_PROJECT_PRODUCTION_URL",
] as const;
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    const value = original[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("ownHost", () => {
  it("prefers the configured host", () => {
    process.env.NEXT_PUBLIC_SHORT_HOST = "s.example";
    expect(ownHost()).toBe("s.example");
  });

  it("falls back to Vercel's production domain, not a preview's", () => {
    // Deliberate: §4's loop is about the address people actually visit, so a
    // preview checks against production rather than its own ephemeral host.
    delete process.env.NEXT_PUBLIC_SHORT_HOST;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "tiny-url.vercel.app";
    expect(ownHost()).toBe("tiny-url.vercel.app");
  });

  it("STRIPS A SCHEME, or the self-reference guard silently stops working", () => {
    /*
     * The gap this file was written for. `assertValidDestination` compares
     * `url.host` — which never contains a scheme — against this value. So
     * `https://s.example` matched nothing, every destination passed, and §4's
     * guard was off with no sign that it was.
     *
     * A scheme is the natural thing to paste into a variable whose value looks
     * like a URL, which is what makes this reachable rather than theoretical.
     */
    process.env.NEXT_PUBLIC_SHORT_HOST = "https://s.example";
    expect(ownHost()).toBe("s.example");

    // The property that actually matters, asserted end to end rather than on
    // the string: a link to our own host is refused.
    expect(() =>
      assertValidDestination("https://s.example/anything", ownHost()),
    ).toThrow();
  });

  it("refuses a self-referencing link whichever way the host was configured", () => {
    for (const configured of [
      "s.example",
      "https://s.example",
      "https://s.example/",
    ]) {
      process.env.NEXT_PUBLIC_SHORT_HOST = configured;
      expect(() =>
        assertValidDestination("https://s.example/loop", ownHost()),
      ).toThrow();
    }
  });

  it("still allows an ordinary destination", () => {
    // The guard must refuse our host and nothing else.
    process.env.NEXT_PUBLIC_SHORT_HOST = "https://s.example";
    expect(() =>
      assertValidDestination("https://example.com/fine", ownHost()),
    ).not.toThrow();
  });
});

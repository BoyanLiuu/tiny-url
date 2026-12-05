import { afterEach, describe, expect, it } from "vitest";

import { shortHost, shortOrigin } from "@/lib/links/short-host";

/**
 * The host the browser-side components print beside a slug.
 *
 * It replaced `MOCK_HOST`, a literal `"tiny-url.vercel.app"` that nine
 * components rendered wherever they ran — so these tests are mostly about the
 * environments that constant was wrong in.
 */

const original = process.env.NEXT_PUBLIC_SHORT_HOST;

afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_SHORT_HOST;
  else process.env.NEXT_PUBLIC_SHORT_HOST = original;
});

describe("shortHost", () => {
  it("uses the configured host when there is one", () => {
    // The same variable `ownHost()` reads first, so the server and the browser
    // cannot disagree about where a link lives.
    process.env.NEXT_PUBLIC_SHORT_HOST = "s.example";
    expect(shortHost()).toBe("s.example");
  });

  it("trims it, because an env var with a stray space is not a host", () => {
    process.env.NEXT_PUBLIC_SHORT_HOST = "  s.example  ";
    expect(shortHost()).toBe("s.example");
  });

  it("treats a whitespace-only value as unset", () => {
    /*
     * `not.toBe("")` was the assertion here, which cannot fail for the thing
     * it names: deleting the trim leaves `"   "`, which is not `""`, and the
     * test stays green. Asserting the actual fallback is what catches it.
     */
    process.env.NEXT_PUBLIC_SHORT_HOST = "   ";
    expect(shortHost()).toBe("tiny-url.vercel.app");
  });

  it("strips a scheme, because the variable will be handed a URL", () => {
    /*
     * The important one. `https://tiny.example` is the natural thing to paste
     * into something named for a host, and without stripping it every link on
     * the page read `https://https://tiny.example/<slug>`.
     *
     * It also silently disabled §4's self-reference guard: `ownHost()` reads
     * the same variable and compares it against a destination's HOST, and a
     * value carrying a scheme matches none.
     */
    process.env.NEXT_PUBLIC_SHORT_HOST = "https://tiny.example";
    expect(shortHost()).toBe("tiny.example");
    expect(shortOrigin()).toBe("https://tiny.example");

    process.env.NEXT_PUBLIC_SHORT_HOST = "http://tiny.example/";
    expect(shortHost()).toBe("tiny.example");
  });

  it("strips a trailing slash", () => {
    process.env.NEXT_PUBLIC_SHORT_HOST = "tiny.example/";
    expect(shortHost()).toBe("tiny.example");
  });
});

describe("shortOrigin", () => {
  it("uses http for localhost and https for everything else", () => {
    /*
     * The bug a reader hits first. `https://${MOCK_HOST}` was hardcoded, so a
     * copy button on a dev machine handed you `https://localhost:3101/abc` —
     * an address that does not answer — and on a deployment it handed you
     * production's host whatever host you were actually on.
     */
    process.env.NEXT_PUBLIC_SHORT_HOST = "localhost:3101";
    expect(shortOrigin()).toBe("http://localhost:3101");

    process.env.NEXT_PUBLIC_SHORT_HOST = "s.example";
    expect(shortOrigin()).toBe("https://s.example");
  });

  it("never emits a double scheme, even when given one", () => {
    /*
     * This passed a BARE host, so it could not catch the bug it is named for —
     * the scheme-prefixing it was meant to guard happens only when the
     * configured value already has one. The input is what makes the test.
     */
    process.env.NEXT_PUBLIC_SHORT_HOST = "https://s.example";
    expect(shortOrigin()).toBe("https://s.example");
    expect(shortOrigin().match(/https?:\/\//g)).toHaveLength(1);
  });
});

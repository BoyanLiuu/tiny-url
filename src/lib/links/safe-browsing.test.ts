import { afterEach, describe, expect, it, vi } from "vitest";

import {
  allowAllDestinations,
  googleSafeBrowsing,
  resetSafeBrowsingWarning,
  UNSAFE_MESSAGE,
} from "@/lib/links/safe-browsing";

/**
 * Safe Browsing, with `fetch` injected — the point of every test here is what
 * happens when Google answers badly, slowly, or not at all.
 */

const KEY = "test-key";

const answering = (body: unknown, status = 200) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  ) as unknown as typeof fetch;

afterEach(() => {
  resetSafeBrowsingWarning();
  vi.restoreAllMocks();
});

describe("googleSafeBrowsing", () => {
  it("passes a destination Google has nothing against", async () => {
    // The API answers `{}` for a clean URL, not `{ matches: [] }`.
    const safe = googleSafeBrowsing({ key: KEY, fetchImpl: answering({}) });
    expect(await safe.check("https://example.com/fine")).toBeNull();
  });

  it("reports a destination Google has flagged", async () => {
    const safe = googleSafeBrowsing({
      key: KEY,
      fetchImpl: answering({
        matches: [{ threatType: "SOCIAL_ENGINEERING" }],
      }),
    });

    expect(await safe.check("https://evil.example/login")).toEqual({
      field: "url",
      code: "unsafe-destination",
      message: UNSAFE_MESSAGE,
    });
  });

  it("asks about the URL it was given, with the threat types §8 cares about", async () => {
    const fetchImpl = answering({});
    const safe = googleSafeBrowsing({ key: KEY, fetchImpl });
    await safe.check("https://example.com/asked");

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0];
    const body = JSON.parse((init as { body: string }).body);

    expect(body.threatInfo.threatEntries).toEqual([
      { url: "https://example.com/asked" },
    ]);
    expect(body.threatInfo.threatTypes).toContain("MALWARE");
    expect(body.threatInfo.threatTypes).toContain("SOCIAL_ENGINEERING");
  });

  describe("failing open, which §8 requires", () => {
    it("allows when the request times out", async () => {
      /*
       * §8: "a slow Google must not stop link creation". This is the test that
       * keeps that promise honest — the alternative is a create path that
       * breaks for everyone, including the honest, whenever Google is slow.
       */
      const onError = vi.fn();
      const safe = googleSafeBrowsing({
        key: KEY,
        timeoutMs: 10,
        fetchImpl: (async (_url: unknown, init?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          })) as unknown as typeof fetch,
        onError,
      });

      expect(await safe.check("https://example.com/slow")).toBeNull();
      expect(onError).toHaveBeenCalledOnce();
    });

    it("allows when the network throws", async () => {
      const onError = vi.fn();
      const safe = googleSafeBrowsing({
        key: KEY,
        fetchImpl: (async () => {
          throw new TypeError("fetch failed");
        }) as unknown as typeof fetch,
        onError,
      });

      expect(await safe.check("https://example.com/down")).toBeNull();
      expect(onError).toHaveBeenCalledOnce();
    });

    it("allows — and reports — when Google refuses the key", async () => {
      /*
       * A 403 is usually our own fault: a key unset, wrong, or past quota. It
       * is the case that must not be read as "this URL is fine", so it fails
       * open WITH a trail rather than in silence. Without `onError` here, a
       * dead key looks exactly like a clean internet.
       */
      const onError = vi.fn();
      const safe = googleSafeBrowsing({
        key: KEY,
        fetchImpl: answering({ error: { code: 403 } }, 403),
        onError,
      });

      expect(await safe.check("https://example.com/x")).toBeNull();
      expect(onError).toHaveBeenCalledOnce();
      expect(String(onError.mock.calls[0][0])).toContain("403");
    });

    it("allows when the answer is not the shape the API documents", async () => {
      // A third party's shape, read defensively. Reading it wrong in the
      // permissive direction shortens a malware link, so the parse checks
      // rather than casts — and anything unrecognised is not a match.
      for (const body of [
        null,
        [],
        "nope",
        { matches: "yes" },
        { matches: {} },
      ]) {
        const safe = googleSafeBrowsing({
          key: KEY,
          fetchImpl: answering(body),
        });
        expect(await safe.check("https://example.com/odd")).toBeNull();
      }
    });
  });

  describe("a missing key, which is not the same as a slow Google", () => {
    it("allows, but says so once rather than per create", async () => {
      /*
       * A timeout is transient and invisible. An unset key means the check
       * never runs AT ALL, for every link, until somebody notices — so it
       * warns, which keeps §8's fail-open promise without pretending the layer
       * is there. Once per process, because a warning on every create is a log
       * nobody reads.
       */
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const fetchImpl = answering({});
      const safe = googleSafeBrowsing({ key: "", fetchImpl });

      expect(await safe.check("https://example.com/a")).toBeNull();
      expect(await safe.check("https://example.com/b")).toBeNull();

      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toContain("SAFE_BROWSING_KEY");
      // And it never called Google, which is the point of the warning.
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });
});

describe("allowAllDestinations", () => {
  it("allows everything, and is named so nobody reaches it by accident", async () => {
    // A test that means "no checking" says so, and a missing key in
    // production is never mistaken for a deliberate choice.
    expect(
      await allowAllDestinations().check("https://evil.example"),
    ).toBeNull();
  });
});

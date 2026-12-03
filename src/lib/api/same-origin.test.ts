import { describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import { assertSameOrigin } from "@/lib/api/same-origin";

/**
 * The only CSRF control in the project, and §7 is explicit that it is this
 * design's to provide: Next validates the origin of a Server Action call, a
 * hand-written route handler gets no such check, and Clerk authenticates from
 * a session cookie the browser attaches to cross-origin requests. Without
 * this, any page a signed-in owner visits can delete their links.
 *
 * A pure header read, so there is no reason for it to have gone untested — a
 * review found it that way.
 */

/** Just the parts `assertSameOrigin` reads. */
const requestWith = (
  headers: Record<string, string>,
  url = "https://tiny-url.vercel.app/api/links/abc",
) =>
  ({
    headers: new Headers(headers),
    nextUrl: new URL(url),
  }) as unknown as Parameters<typeof assertSameOrigin>[0];

const refusal = (headers: Record<string, string>) => {
  try {
    assertSameOrigin(requestWith(headers));
    return null;
  } catch (error) {
    return isApiError(error) ? error : null;
  }
};

describe("assertSameOrigin", () => {
  it("allows a fetch from our own page", () => {
    expect(() =>
      assertSameOrigin(requestWith({ "sec-fetch-site": "same-origin" })),
    ).not.toThrow();
  });

  it("allows a request the user typed or bookmarked", () => {
    // `none` means no initiating site. It cannot be a forged write, because
    // nothing a user types is a PATCH.
    expect(() =>
      assertSameOrigin(requestWith({ "sec-fetch-site": "none" })),
    ).not.toThrow();
  });

  it("refuses a cross-site request with 403, not 503", () => {
    /*
     * The status matters: 503 — which this first answered — tells the caller
     * to try again later, which is the wrong advice for a forged request and
     * the wrong advice for an honest one that will never be allowed.
     */
    const error = refusal({ "sec-fetch-site": "cross-site" });

    expect(error?.code).toBe("cross-origin");
    expect(error?.status).toBe(403);
  });

  it("refuses same-site, which is a different site on the same registrable domain", () => {
    // `evil.example.vercel.app` is same-site with `tiny-url.vercel.app` and
    // has no business issuing writes here. Treating `same-site` as friendly is
    // the subtle way to leave this open on a shared parent domain.
    expect(refusal({ "sec-fetch-site": "same-site" })?.status).toBe(403);
  });

  it("falls back to Origin when Sec-Fetch-Site is absent", () => {
    // Older browsers send `Origin` and not `Sec-Fetch-Site`.
    expect(() =>
      assertSameOrigin(requestWith({ origin: "https://tiny-url.vercel.app" })),
    ).not.toThrow();

    expect(refusal({ origin: "https://evil.example" })?.status).toBe(403);
  });

  it("refuses a request carrying neither header", () => {
    /*
     * The conservative direction, and the one worth stating: every browser
     * that can run this app's JavaScript sends `Sec-Fetch-Site`, so "neither
     * header" means something that is not one of them. On a destructive route
     * the safe answer to that is no — and `curl -X DELETE` with no headers is
     * exactly the shape of a script someone points at an API.
     */
    expect(refusal({})?.status).toBe(403);
  });

  it("compares the whole origin, not just the host", () => {
    // `http://` where we serve `https://` is a different origin, and a
    // downgrade is how a network attacker gets a foothold.
    expect(refusal({ origin: "http://tiny-url.vercel.app" })?.status).toBe(403);
  });

  it("does not accept an origin that merely starts with ours", () => {
    // `tiny-url.vercel.app.evil.example` is a classic prefix trick; an
    // implementation using `startsWith` would wave it through.
    expect(
      refusal({ origin: "https://tiny-url.vercel.app.evil.example" })?.status,
    ).toBe(403);
  });
});

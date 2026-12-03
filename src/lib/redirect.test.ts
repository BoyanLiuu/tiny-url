import { describe, expect, it } from "vitest";

import {
  couldBeSlug,
  decideRedirect,
  readSlug,
  type RedirectTarget,
} from "@/lib/redirect";

const NOW = new Date("2026-12-03T12:00:00.000Z");

const link = (overrides: Partial<RedirectTarget> = {}): RedirectTarget => ({
  id: "lnk_1",
  slug: "launch",
  destinationUrl: "https://example.com/blog/launching-the-thing",
  isActive: true,
  expiresAt: null,
  ...overrides,
});

describe("decideRedirect", () => {
  it("sends a live link to its destination", () => {
    expect(decideRedirect(link(), NOW)).toEqual({
      kind: "go",
      target: link(),
    });
  });

  it("answers missing for no link at all, which is 404 and not 410", () => {
    // §3: a deleted slug reads as though it never existed, because there is no
    // longer an owner who could have switched it off. 410 would say "was
    // here", which for a deleted link is information its owner removed.
    expect(decideRedirect(null, NOW)).toEqual({ kind: "missing" });
  });

  it("answers paused for a switched-off link", () => {
    expect(decideRedirect(link({ isActive: false }), NOW)).toEqual({
      kind: "paused",
      slug: "launch",
    });
  });

  it("answers expired once the end date has passed", () => {
    const expiresAt = "2026-12-01T00:00:00.000Z";
    expect(decideRedirect(link({ expiresAt }), NOW)).toEqual({
      kind: "expired",
      slug: "launch",
      expiresAt,
    });
  });

  it("still goes while the end date is in the future", () => {
    const expiresAt = "2026-12-31T00:00:00.000Z";
    expect(decideRedirect(link({ expiresAt }), NOW).kind).toBe("go");
  });

  it("treats the expiry instant itself as over", () => {
    // `<=`, not `<`. An expiry is the instant the link stops, so a link
    // expiring at midnight is dead at midnight — not one millisecond later.
    // Off by one here means a link lives for an extra tick at every boundary,
    // which is invisible until someone tests exactly on it.
    const atTheInstant = decideRedirect(
      link({ expiresAt: NOW.toISOString() }),
      NOW,
    );
    expect(atTheInstant.kind).toBe("expired");

    const oneMsBefore = decideRedirect(
      link({ expiresAt: new Date(NOW.getTime() + 1).toISOString() }),
      NOW,
    );
    expect(oneMsBefore.kind).toBe("go");
  });

  it("reads a link that is both paused and expired as paused", () => {
    // Deliberate, and visible to the recipient: the owner did something they
    // can undo, where a date passing is nobody's decision. The design draws
    // the two as separate screens, so which wins is a product choice.
    expect(
      decideRedirect(
        link({ isActive: false, expiresAt: "2026-12-01T00:00:00.000Z" }),
        NOW,
      ),
    ).toEqual({ kind: "paused", slug: "launch" });
  });
});

describe("readSlug", () => {
  it("reads a plain slug as a visit", () => {
    expect(readSlug("launch")).toEqual({ slug: "launch", preview: false });
  });

  it("reads a trailing + as a preview of the slug before it", () => {
    expect(readSlug("launch+")).toEqual({ slug: "launch", preview: true });
  });

  it("strips exactly one +, so launch++ is not a preview of launch+", () => {
    // `+` is outside the alias charset, so `launch+` cannot be a real slug —
    // this must fall through to a 404 rather than previewing something that
    // could never exist.
    expect(readSlug("launch++")).toEqual({ slug: "launch+", preview: true });
  });

  it("does not treat a + elsewhere in the slug as a suffix", () => {
    expect(readSlug("la+unch")).toEqual({ slug: "la+unch", preview: false });
  });

  it("reads a lone + as a preview of nothing", () => {
    // Which then looks up the empty slug and finds nothing: a 404, not a
    // crash and not a preview page with a blank destination.
    expect(readSlug("+")).toEqual({ slug: "", preview: true });
  });
});

describe("couldBeSlug", () => {
  it("accepts the shapes this app issues and allows", () => {
    expect(couldBeSlug("Xk3pQ9a")).toBe(true); // a generated code
    expect(couldBeSlug("abc")).toBe(true); // the shortest alias
    expect(couldBeSlug("a".repeat(32))).toBe(true); // the longest
    expect(couldBeSlug("my_link-2")).toBe(true);
  });

  it("rejects what cannot be a slug, so the database is never asked", () => {
    /*
     * `app/[slug]/route.ts` matches EVERY single segment at the root, so
     * without this guard a browser asking for `/favicon.ico` cost a database
     * query and an internal page fetch on every page load — measured, not
     * supposed. The hot path is also the one place an unauthenticated
     * stranger can spend our database for free.
     */
    expect(couldBeSlug("favicon.ico")).toBe(false); // the one that was measured
    expect(couldBeSlug("")).toBe(false);
    expect(couldBeSlug("ab")).toBe(false); // under three
    expect(couldBeSlug("a".repeat(33))).toBe(false); // over thirty-two
    expect(couldBeSlug("robots.txt")).toBe(false);
    expect(couldBeSlug("some/path")).toBe(false);
    expect(couldBeSlug("space here")).toBe(false);
    expect(couldBeSlug("launch+")).toBe(false); // the suffix is stripped first
  });
});

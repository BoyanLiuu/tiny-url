import { beforeEach, describe, expect, it } from "vitest";

import {
  clearMockLinks,
  configureMock,
  MOCK_HOST,
  MOCK_OWNER_ID,
  resetMock,
} from "@/lib/api/mock";
import {
  createLink,
  deleteLink,
  getLink,
  getStats,
  listLinks,
  updateLink,
} from "@/lib/api/links";
import {
  type ApiErrorCode,
  isApiError,
  isValidationError,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";

/** Latency is the point of the mock, but not of these tests. */
beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
});

const expectApiError = async (call: Promise<unknown>, code: ApiErrorCode) => {
  await expect(call).rejects.toSatisfy(
    (error: unknown) => isApiError(error) && error.code === code,
  );
};

describe("create then list", () => {
  it("puts a new link at the top of the list", async () => {
    const before = await listLinks();
    const created = await createLink({ url: "https://example.com/a" });
    const after = await listLinks();

    expect(after.totalLinks).toBe(before.totalLinks + 1);
    expect(after.links[0].slug).toBe(created.slug);
  });

  it("returns a short URL on this app's own host", async () => {
    const created = await createLink({ url: "https://example.com/a" });
    expect(created.shortUrl).toBe(`https://${MOCK_HOST}/${created.slug}`);
  });

  it("generates a six-character slug when no alias is given", async () => {
    const created = await createLink({ url: "https://example.com/a" });
    expect(created.slug).toHaveLength(6);
  });

  it("honours a custom alias", async () => {
    const created = await createLink({
      url: "https://example.com/a",
      slug: "spring",
    });
    expect(created.slug).toBe("spring");
  });
});

describe("ownership and expiry follow the session", () => {
  it("gives a signed-in creator a link with no end date", async () => {
    await createLink({ url: "https://example.com/a" });
    const { links } = await listLinks();

    expect(links[0].clerkUserId).toBe(MOCK_OWNER_ID);
    expect(links[0].expiresAt).toBeNull();
  });

  it("refuses an anonymous date beyond the 30-day limit, rather than quietly cutting it", async () => {
    // §8 calls the 30-day default the only layer limiting damage from abuse
    // nobody noticed, and the homepage now offers the field — so naming 2099
    // must not be a way to buy what signing in is supposed to buy. Clamping
    // it silently would have shown "Set: stops 2099-12-31" over a link that
    // stops next month.
    configureMock({ signedIn: false });

    await expectApiError(
      createLink({
        url: "https://example.com/forever",
        expiresAt: "2099-12-31T00:00:00.000Z",
      }),
      "invalid-expiry",
    );
    expect((await listLinks()).totalLinks).toBe(5);
  });

  it("keeps an anonymous creator's date when it is sooner than the limit", async () => {
    configureMock({ signedIn: false });
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await createLink({
      url: "https://example.com/brief",
      expiresAt: tomorrow,
    });
    const link = (await listLinks()).links.find(
      (candidate) => candidate.slug === created.slug,
    );

    expect(link!.expiresAt).toBe(tomorrow);
  });

  it("gives an anonymous creator an ownerless link that expires", async () => {
    configureMock({ signedIn: false });
    await createLink({ url: "https://example.com/a" });
    const { links } = await listLinks();

    expect(links[0].clerkUserId).toBeNull();
    expect(links[0].expiresAt).not.toBeNull();
  });
});

describe("the errors every screen has to render", () => {
  it("refuses a non-http scheme", async () => {
    await expectApiError(
      createLink({ url: "ftp://example.com" }),
      "invalid-url",
    );
  });

  it("refuses a private address", async () => {
    await expectApiError(
      createLink({ url: "http://192.168.1.1/admin" }),
      "private-address",
    );
  });

  it("refuses a link back at this host", async () => {
    await expectApiError(
      createLink({ url: `https://${MOCK_HOST}/Xk3pQ9a` }),
      "self-reference",
    );
  });

  it("refuses a taken alias", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "launch" }),
      "alias-taken",
    );
  });

  it("refuses an alias with illegal characters, as an alias not a URL", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "no spaces" }),
      "invalid-alias",
    );
  });

  it("refuses an alias shorter than the three characters §4 specifies", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "ab" }),
      "invalid-alias",
    );
  });

  it("refuses an alias longer than the thirty-two §4 specifies", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "a".repeat(33) }),
      "invalid-alias",
    );
  });

  it("accepts an alias at each end of the specified range", async () => {
    const shortest = await createLink({
      url: "https://example.com/a",
      slug: "abc",
    });
    const longest = await createLink({
      url: "https://example.com/b",
      slug: "a".repeat(32),
    });
    expect(shortest.slug).toBe("abc");
    expect(longest.slug).toHaveLength(32);
  });

  it("refuses a reserved alias", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "dashboard" }),
      "alias-reserved",
    );
  });

  it("refuses a destination Safe Browsing would flag", async () => {
    await expectApiError(
      createLink({ url: "https://malware.example.com/x" }),
      "unsafe-destination",
    );
  });

  it("reports rate limiting rather than failing silently", async () => {
    configureMock({ failure: "rate-limit" });
    await expectApiError(
      createLink({ url: "https://example.com/a" }),
      "rate-limited",
    );
  });

  it("fails the list when asked to, for the error state", async () => {
    configureMock({ failure: "list" });
    await expectApiError(listLinks(), "unavailable");
  });

  it("fails stats independently of the list", async () => {
    configureMock({ failure: "stats" });
    const { links } = await listLinks();
    expect(links.length).toBeGreaterThan(0);
    await expectApiError(getStats("lnk_1", "30d"), "unavailable");
  });
});

describe("update and delete", () => {
  it("changes a destination", async () => {
    const updated = await updateLink("lnk_1", {
      destinationUrl: "https://example.com/moved",
    });
    expect(updated.destinationUrl).toBe("https://example.com/moved");
  });

  it("validates a new destination the same way creation does", async () => {
    await expectApiError(
      updateLink("lnk_1", { destinationUrl: "http://127.0.0.1:3000" }),
      "private-address",
    );
  });

  it("switches a link off without removing it", async () => {
    await updateLink("lnk_1", { isActive: false });
    const { links, totalLinks } = await listLinks();

    expect(totalLinks).toBe(5);
    expect(links.find((link) => link.id === "lnk_1")?.isActive).toBe(false);
  });

  it("frees the alias on delete, so the same one can be claimed again", async () => {
    await deleteLink("lnk_2");
    const created = await createLink({
      url: "https://example.com/again",
      slug: "launch",
    });
    expect(created.slug).toBe("launch");
  });

  it("reports a missing link rather than resolving", async () => {
    await expectApiError(deleteLink("lnk_nope"), "not-found");
  });

  it("lets an expired link be edited without touching its expiry", async () => {
    // `lnk_4` expired two days ago. An edit screen is filled from the link it
    // is editing, so it sends that expiry straight back — re-judging it as
    // "must be in the future" made a link unsaveable exactly once it had
    // expired, complaining about a field nobody touched.
    const expired = await getLink("lnk_4");
    const updated = await updateLink("lnk_4", {
      title: "Spring promo, retired",
      expiresAt: expired.expiresAt,
    });

    expect(updated.title).toBe("Spring promo, retired");
    expect(updated.expiresAt).toBe(expired.expiresAt);
  });

  it("still refuses an expiry moved into the past", async () => {
    await expectApiError(
      updateLink("lnk_1", { expiresAt: "2020-01-01" }),
      "invalid-expiry",
    );
  });

  it("reports an update's field failures the way creation does", async () => {
    // The edit screen is the create screen in the design, so it has to be
    // able to show every field at once from the same error shape.
    const error = await updateLink("lnk_1", {
      destinationUrl: "http://127.0.0.1:3000",
      expiresAt: "2020-01-01",
    }).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    expect(
      isValidationError(error) ? error.issues.map((issue) => issue.field) : [],
    ).toEqual(["url", "expiresAt"]);
  });

  it("clears an expiry when one is sent as null", async () => {
    const updated = await updateLink("lnk_2", { expiresAt: null });
    expect(updated.expiresAt).toBeNull();
  });

  it("refuses a moment earlier today on a link that expires tonight", async () => {
    // Keyed on the day alone, "same day" forgave this and stored an expiry
    // in the past, killing a link its owner was extending.
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const created = await createLink({
      url: "https://example.com/today-only",
      expiresAt: endOfToday.toISOString(),
    });
    const link = (await listLinks()).links.find(
      (candidate) => candidate.slug === created.slug,
    );

    const thisMorning = new Date();
    thisMorning.setHours(0, 0, 0, 0);
    await expectApiError(
      updateLink(link!.id, { expiresAt: thisMorning.toISOString() }),
      "invalid-expiry",
    );
  });

  it("refuses a destination Safe Browsing would flag on an edit too", async () => {
    // Checking only creation leaves the obvious way around it: make a link to
    // somewhere harmless, then point it wherever you wanted.
    await expectApiError(
      updateLink("lnk_1", { destinationUrl: "https://malware.example.com/x" }),
      "unsafe-destination",
    );
  });

  it("extends a link to the end of the day it already expires on", async () => {
    // `lnk_2` expires at a mid-afternoon instant four days out. Picking that
    // same date means "run to the end of it" — treating an unchanged day as
    // nothing to do saved successfully and changed nothing.
    const before = await getLink("lnk_2");
    const day = new Date(before.expiresAt!);
    const endOfThatDay = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      23,
      59,
      59,
      999,
    ).toISOString();

    const updated = await updateLink("lnk_2", { expiresAt: endOfThatDay });

    expect(updated.expiresAt).toBe(endOfThatDay);
    expect(updated.expiresAt).not.toBe(before.expiresAt);
  });
});

describe("stats", () => {
  it("leaves quiet days out of the series, because gaps are filled client-side", async () => {
    const stats = await getStats("lnk_1", "30d");
    const days = stats.series.map((point) => point.day);

    expect(days.length).toBeGreaterThan(0);
    expect(days.length).toBeLessThan(30);
    expect(new Set(days).size).toBe(days.length);
  });

  it("returns the series in ascending date order", async () => {
    const stats = await getStats("lnk_1", "30d");
    const days = stats.series.map((point) => point.day);

    expect(days).toEqual([...days].sort());
  });

  it("counts fewer unique visitors than clicks", async () => {
    const stats = await getStats("lnk_1", "30d");
    expect(stats.uniqueVisitors).toBeLessThan(stats.totalClicks);
  });

  it("gives a link with no clicks an empty series, for the empty state", async () => {
    const stats = await getStats("lnk_5", "30d");
    expect(stats.series).toEqual([]);
    expect(stats.totalClicks).toBe(0);
  });

  it("narrows the series as the range narrows", async () => {
    const month = await getStats("lnk_1", "30d");
    const week = await getStats("lnk_1", "7d");
    expect(week.series.length).toBeLessThan(month.series.length);
  });
});

describe("the states the design file draws", () => {
  it("can present an empty list", async () => {
    clearMockLinks();
    const { links, totalLinks } = await listLinks();

    expect(links).toEqual([]);
    expect(totalLinks).toBe(0);
  });

  it("takes time when latency is configured", async () => {
    configureMock({ latencyMs: 30 });
    const started = Date.now();
    await listLinks();
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
  });
});

describe("titles", () => {
  it("stores a title given at creation", async () => {
    await createLink({ url: "https://example.com/a", title: "Launch notes" });
    const { links } = await listLinks();
    expect(links[0].title).toBe("Launch notes");
  });

  it("leaves a link untitled when none is given", async () => {
    await createLink({ url: "https://example.com/a" });
    const { links } = await listLinks();
    expect(links[0].title).toBeNull();
  });

  it("treats a whitespace-only title as no title", async () => {
    await createLink({ url: "https://example.com/a", title: "   " });
    const { links } = await listLinks();
    expect(links[0].title).toBeNull();
  });

  it("accepts a title at the cap and refuses one past it", async () => {
    const atCap = "x".repeat(TITLE_MAX_LENGTH);
    await createLink({ url: "https://example.com/a", title: atCap });
    const { links } = await listLinks();
    expect(links[0].title).toBe(atCap);

    await expectApiError(
      createLink({
        url: "https://example.com/b",
        title: "x".repeat(TITLE_MAX_LENGTH + 1),
      }),
      "title-too-long",
    );
  });

  it("accepts a title that only exceeds the cap through trailing space", async () => {
    const padded = `${"x".repeat(TITLE_MAX_LENGTH)}    `;
    await createLink({ url: "https://example.com/a", title: padded });
    const { links } = await listLinks();
    expect(links[0].title).toHaveLength(TITLE_MAX_LENGTH);
  });

  it("can set, change and clear a title through update", async () => {
    await updateLink("lnk_4", { title: "Spring promo" });
    expect((await listLinks()).links.find((l) => l.id === "lnk_4")?.title).toBe(
      "Spring promo",
    );

    await updateLink("lnk_4", { title: null });
    expect(
      (await listLinks()).links.find((l) => l.id === "lnk_4")?.title,
    ).toBeNull();
  });

  it("leaves the title alone when update omits it", async () => {
    await updateLink("lnk_1", { isActive: false });
    expect((await listLinks()).links.find((l) => l.id === "lnk_1")?.title).toBe(
      "EXPLAIN ANALYZE notes",
    );
  });

  it("ships one untitled fixture, so the em-dash row is reachable", async () => {
    const { links } = await listLinks();
    expect(links.filter((link) => link.title === null)).toHaveLength(1);
  });
});

describe("search and filtering, answered by the server", () => {
  it("matches on title", async () => {
    const { links } = await listLinks({ q: "EXPLAIN" });
    expect(links).toHaveLength(1);
    expect(links[0].id).toBe("lnk_1");
  });

  it("matches on alias", async () => {
    const { links } = await listLinks({ q: "launch" });
    expect(links.map((link) => link.slug)).toContain("launch");
  });

  it("matches on destination", async () => {
    const { links } = await listLinks({ q: "google.com" });
    expect(links).toHaveLength(1);
  });

  it("is case-insensitive", async () => {
    const upper = await listLinks({ q: "EXPLAIN ANALYZE" });
    const lower = await listLinks({ q: "explain analyze" });
    expect(lower.links).toEqual(upper.links);
  });

  it("returns nothing for a term that matches nothing", async () => {
    const { links, totalLinks } = await listLinks({ q: "zzzzz" });
    expect(links).toEqual([]);
    expect(totalLinks).toBe(0);
  });

  it("splits live from ended, counting expired and paused as ended", async () => {
    const live = await listLinks({ status: "live" });
    const ended = await listLinks({ status: "ended" });

    expect(live.links.map((link) => link.id).sort()).toEqual([
      "lnk_1",
      "lnk_2",
      "lnk_5",
    ]);
    expect(ended.links.map((link) => link.id).sort()).toEqual([
      "lnk_3",
      "lnk_4",
    ]);
  });

  it("counts every match for the chips, not just the page on screen", async () => {
    const { counts, links } = await listLinks({ pageSize: 2 });

    expect(links).toHaveLength(2);
    expect(counts.all).toBe(5);
    expect(counts.live + counts.ended).toBe(counts.all);
  });

  it("keeps every chip's count while one chip is selected", async () => {
    // The point of the chips is to show what the other filters would give you.
    // Counting after the status filter makes the unselected ones read zero.
    const { links, counts } = await listLinks({ status: "live" });

    expect(links).toHaveLength(3);
    expect(counts.live).toBe(3);
    expect(counts.ended).toBe(2);
    expect(counts.all).toBe(5);
  });

  it("narrows the chip counts to the search, not to the whole table", async () => {
    const { counts } = await listLinks({ q: "example.com" });
    expect(counts.all).toBeLessThan(5);
    expect(counts.live + counts.ended).toBe(counts.all);
  });

  it("paginates whatever the filters left", async () => {
    const first = await listLinks({ status: "live", page: 1, pageSize: 2 });
    const second = await listLinks({ status: "live", page: 2, pageSize: 2 });

    expect(first.links).toHaveLength(2);
    expect(second.links).toHaveLength(1);
    expect(first.totalLinks).toBe(3);
  });
});

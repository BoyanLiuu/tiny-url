import { beforeEach, describe, expect, it } from "vitest";

/*
 * CREATE COMES FROM THE MOCK, NOT FROM THE SEAM, and the rest still comes
 * from the seam because the rest is still mocked.
 *
 * `links.ts`'s `createLink` became a real `fetch` at step 6, so calling it
 * here asked jsdom to reach `/api/links` with no server behind it —
 * `TypeError: Failed to parse URL`, thirteen times. These are the MOCK's
 * tests; they were only ever reaching it through the seam by accident, and
 * that accident is what made them break the moment the seam became real.
 *
 * Step 7 moved the other four across — list, one link, update and delete — so
 * only `getStats` still comes from the seam. Steps 9 and 10 take that one, at
 * which point this file imports nothing from `links.ts` at all.
 */
import {
  ageInDays,
  bucketsFor,
  clearMockLinks,
  configureMock,
  MOCK_HOST,
  mockCreateLink as createLink,
  mockDeleteLink as deleteLink,
  mockGetLink as getLink,
  mockListLinks as listLinks,
  MOCK_OWNER_ID,
  mockUpdateLink as updateLink,
  resetMock,
} from "@/lib/api/mock";
// `getStats` is the last one still mocked behind the seam; steps 9 and 10 move
// it, and this import comes down with it.
import { getStats } from "@/lib/api/links";
import {
  type ApiErrorCode,
  isApiError,
  isValidationError,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";

/** Latency is the point of the mock, but not of these tests. */
beforeEach(() => {
  resetMock();
  /*
   * `signedIn` is set EXPLICITLY, not inherited. These tests used to lean on
   * the module's default, and step 6 flipped it to `false` — because the real
   * create path is anonymous until Clerk lands — which failed eight of them at
   * once. A test that depends on a default it does not name is a test that
   * breaks when something unrelated changes its mind.
   *
   * The signed-in cases are the majority here, so that is the default for the
   * suite; the anonymous ones say so individually, as they already did.
   */
  configureMock({ latencyMs: 0, signedIn: true });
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
    const days = stats.series.map((point) => point.at);

    expect(days.length).toBeGreaterThan(0);
    expect(days.length).toBeLessThan(30);
    expect(new Set(days).size).toBe(days.length);
  });

  it("returns the series in ascending date order", async () => {
    const stats = await getStats("lnk_1", "30d");
    const days = stats.series.map((point) => point.at);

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

  it("buckets by hour for 24 hours and by day for longer ranges", async () => {
    expect((await getStats("lnk_1", "24h")).granularity).toBe("hour");
    expect((await getStats("lnk_1", "7d")).granularity).toBe("day");
    expect((await getStats("lnk_1", "30d")).granularity).toBe("day");
    expect((await getStats("lnk_1", "all")).granularity).toBe("day");
  });

  it("spans a day for the 24-hour range, not a month", async () => {
    const stats = await getStats("lnk_1", "24h");
    const first = new Date(stats.series[0].at).getTime();
    const last = new Date(stats.series[stats.series.length - 1].at).getTime();
    expect(last - first).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
  });

  it("puts the last click inside the newest bucket, not on its boundary", async () => {
    const stats = await getStats("lnk_1", "30d");
    const newest = new Date(stats.series[stats.series.length - 1].at).getTime();
    const last = new Date(stats.lastClickAt!).getTime();

    // `at` is a bucket start by contract. Reporting it as the last click
    // renders as exactly midnight, every time, for a figure shown to the
    // minute — so it is a moment within the bucket instead.
    expect(last).toBeGreaterThan(newest);
    expect(last).toBeLessThanOrEqual(Date.now());
  });

  it("reports no last click when the range holds none", async () => {
    const quiet = await getStats("lnk_5", "30d");
    expect(quiet.lastClickAt).toBeNull();
  });

  it("starts every bucket on its own boundary", async () => {
    const hourly = await getStats("lnk_1", "24h");
    for (const point of hourly.series) {
      expect(new Date(point.at).getTime() % (60 * 60 * 1000)).toBe(0);
    }

    const daily = await getStats("lnk_1", "7d");
    for (const point of daily.series) {
      expect(new Date(point.at).getTime() % (24 * 60 * 60 * 1000)).toBe(0);
    }
  });

  it("labels a null referrer as the design does, not as 'direct'", async () => {
    const stats = await getStats("lnk_1", "30d");
    expect(stats.referrers.map((row) => row.name)).toContain(
      "Direct or unknown",
    );
  });

  it("adds up to the all-time count the card beside it shows", async () => {
    // Both numbers are on screen together, so they cannot disagree. The quiet
    // rule drops about one bucket in five, so a flat rate over every bucket
    // left "All time" a fifth short of the card: 1,060 against 1,284.
    for (const id of ["lnk_1", "lnk_2", "lnk_3", "lnk_4"]) {
      const link = await getLink(id);
      const stats = await getStats(id, "all");
      expect(stats.totalClicks).toBe(link.totalClicks);
    }
  });

  it("gives a young link its whole life for a range longer than that life", async () => {
    // `lnk_2` is 12 days old, so its 30-day window is its life — and a rate
    // stretched across 30 days of a 12-day life reported 656 of its 317.
    const link = await getLink("lnk_2");
    const month = await getStats("lnk_2", "30d");

    expect(month.totalClicks).toBe(link.totalClicks);
  });

  it("never reports more clicks in a range than the link has had", async () => {
    // `perDay` across every bucket of a range wider than the link's life gave
    // `lnk_2` 656 clicks "in 30 days" against 317 all time, on bars standing
    // before it was made.
    const link = await getLink("lnk_2");
    for (const range of ["24h", "7d", "30d", "all"] as const) {
      const stats = await getStats("lnk_2", range);
      expect(stats.totalClicks).toBeLessThanOrEqual(link.totalClicks);
    }
  });

  it("draws nothing before the link existed", async () => {
    const link = await getLink("lnk_3");
    const stats = await getStats("lnk_3", "30d");
    const created = new Date(link.createdAt).getTime();

    for (const point of stats.series) {
      // The bucket may straddle the creation moment; it may not end before it.
      expect(
        new Date(point.at).getTime() + 24 * 60 * 60 * 1000,
      ).toBeGreaterThan(created);
    }
  });

  it("reports a day's worth of clicks in a day, not the whole life", async () => {
    // Dividing the all-time total by the bucket count made every range sum to
    // the same number, so the selector changed the column count and nothing
    // else: 24 hours reported nearly every click the link had ever had.
    const link = await getLink("lnk_1");
    const [day, week, month] = [
      await getStats("lnk_1", "24h"),
      await getStats("lnk_1", "7d"),
      await getStats("lnk_1", "30d"),
    ];

    expect(day.totalClicks).toBeLessThan(week.totalClicks);
    expect(week.totalClicks).toBeLessThan(month.totalClicks);
    expect(month.totalClicks).toBeLessThanOrEqual(link.totalClicks);
    // A day of a 34-day-old link's 1,284 clicks is tens, not hundreds.
    expect(day.totalClicks).toBeLessThan(link.totalClicks / 10);
  });

  it("gives the newest bucket clicks, so the chart does not end on a gap", async () => {
    // `(0 * 7) % 5` is zero, so the rule that drops quiet buckets dropped the
    // newest one for every link.
    const stats = await getStats("lnk_1", "7d");
    const newest = Math.floor(Date.now() / (24 * 60 * 60 * 1000));

    expect(
      new Date(stats.series[stats.series.length - 1].at).getTime() /
        (24 * 60 * 60 * 1000),
    ).toBe(newest);
  });

  it("counts all time as the link's own age, not a fixed window", async () => {
    // `lnk_3` was made 8 days ago. A fixed 45-day window drew clicks on days
    // before it existed, under a caption saying every day since it was made.
    const stats = await getStats("lnk_3", "all");
    expect(stats.buckets).toBeLessThanOrEqual(9);
    expect(stats.buckets).toBeGreaterThan(1);
  });

  it("counts all time as the whole age of an older link", async () => {
    // `lnk_4` was made exactly 40 days ago, and the age is rounded up — so
    // the answer is 40 or 41 depending on how many milliseconds have passed
    // since the seed. Asserting 40 exactly failed on three runs in eight.
    const stats = await getStats("lnk_4", "all");
    expect(stats.buckets).toBeGreaterThanOrEqual(40);
    expect(stats.buckets).toBeLessThanOrEqual(41);
  });

  it("takes a link's age from the link, not from the display cap", async () => {
    // The window a chart shows is capped; the rate behind it is not. Capping
    // both gave a link six times older than the cap a per-day figure six
    // times too high.
    //
    // One `now` for the fixture and the assertion, not one each. `ageInDays`
    // rounds a part-day up, so with two clocks the millisecond this test
    // spends building the link makes an exactly-300-day-old fixture 301 days
    // old — which it did, intermittently, until the two were shared.
    const now = Date.now();
    const ancient = {
      ...(await getLink("lnk_1")),
      createdAt: new Date(now - 300 * 24 * 60 * 60 * 1000).toISOString(),
    };

    expect(ageInDays(ancient, now)).toBe(300);
    expect(bucketsFor("all", ancient, now)).toBe(45);
  });

  it("varies the buckets, so the chart says when and not only how many", async () => {
    const stats = await getStats("lnk_1", "30d");
    const counts = new Set(stats.series.map((point) => point.clicks));

    // A row of identical bars carries no information about when the clicks
    // happened, which is the whole subject of the screen.
    expect(counts.size).toBeGreaterThan(3);
  });

  it("caps all time, so an ancient link is not a chart of a thousand bars", async () => {
    const ancient = {
      ...(await getLink("lnk_1")),
      createdAt: new Date(Date.now() - 900 * 24 * 60 * 60 * 1000).toISOString(),
    };

    expect(bucketsFor("all", ancient, Date.now())).toBe(45);
    // The fixed ranges are fixed, however old the link is.
    expect(bucketsFor("30d", ancient, Date.now())).toBe(30);
  });

  it("keeps the aggregate row last, however big it is", async () => {
    // "Other countries" outweighs every country but one; sorted with them it
    // read as the second largest country.
    const stats = await getStats("lnk_1", "30d");
    const names = stats.countries.map((row) => row.name);

    expect(names[names.length - 1]).toBe("Other countries");
    expect(stats.referrers[stats.referrers.length - 1].name).toBe(
      "Other sources",
    );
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

// @vitest-environment node

import "dotenv/config";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import { db } from "@/lib/db/client";
import { getStats } from "@/lib/stats/queries";

/**
 * The analytics aggregates, against the real tables. Step 9's objective is
 * "numbers that match a count you wrote by hand", so every expectation below
 * is a LITERAL derived from the fixture, with the arithmetic in a comment —
 * never a second call to the thing under test, and never a re-run of the same
 * SQL, either of which would agree with a wrong query.
 *
 * `NOW` IS INJECTED, and the fixture is placed relative to it. A clock near
 * today cannot tell an injected clock from the wall clock, and this project
 * has already shipped one test that passed for exactly that reason.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZs${Date.now().toString(36)}`;

const ANA = `${run}_ana`;
const BO = `${run}_bo`;

/** Mid-day, mid-hour, so no boundary is accidentally aligned. */
const NOW = new Date("2026-03-10T12:00:00.000Z");
const CREATED = new Date("2026-01-10T00:00:00.000Z");

let linkId = "";
let bosLinkId = "";

/*
 * SIX CLICKS, EACH PLACED TO ANSWER ONE QUESTION.
 *
 *   1, 2  two clicks today from ONE visitor — so `totalClicks` and
 *         `uniqueVisitors` must differ, which they cannot if either is wrong.
 *   3     yesterday, 08:00 — inside 30d, OUTSIDE the 24h window, so it is
 *         what proves the window narrows rather than the granularity merely
 *         changing.
 *   4     EXACTLY on the 30-day boundary, and fully null — the inclusive edge
 *         of `ts >= start`, and the row that makes the `Unknown` labels
 *         appear.
 *   5     one millisecond BEFORE that boundary — excluded from 30d, included
 *         in all. The off-by-one, pinned from both sides.
 *   6     mid-January — far outside 30d, inside all.
 */
const clicks = [
  {
    ts: new Date("2026-03-10T10:00:00.000Z"),
    country: "GB",
    referrerHost: "google.com",
    deviceType: "mobile",
    os: "iOS",
    browser: "Safari",
    ipHash: "h1",
  },
  {
    ts: new Date("2026-03-10T11:00:00.000Z"),
    country: "GB",
    referrerHost: null,
    deviceType: "mobile",
    os: "iOS",
    browser: "Safari",
    ipHash: "h1",
  },
  {
    ts: new Date("2026-03-09T08:00:00.000Z"),
    country: "US",
    referrerHost: "news.ycombinator.com",
    deviceType: "desktop",
    os: "macOS",
    browser: "Chrome",
    ipHash: "h2",
  },
  {
    ts: new Date("2026-02-09T00:00:00.000Z"),
    country: null,
    referrerHost: null,
    deviceType: null,
    os: null,
    browser: null,
    ipHash: null,
  },
  {
    ts: new Date("2026-02-08T23:59:59.999Z"),
    country: "FR",
    referrerHost: "example.com",
    deviceType: "tablet",
    os: "Android",
    browser: "Chrome",
    ipHash: "h3",
  },
  {
    ts: new Date("2026-01-15T00:00:00.000Z"),
    country: "FR",
    referrerHost: "example.com",
    deviceType: "tablet",
    os: "Android",
    browser: "Chrome",
    ipHash: "h3",
  },
];

/** Breakdowns as a map, so a tie's order cannot make a content test flake. */
const byName = (rows: { name: string; clicks: number }[]) =>
  Object.fromEntries(rows.map((row) => [row.name, row.clicks]));

describe.runIf(ENABLED)("the stats aggregates", () => {
  beforeAll(async () => {
    const link = await db.link.create({
      data: {
        slug: `${run}-stats`,
        destinationUrl: "https://example.com/stats",
        clerkUserId: ANA,
        createdAt: CREATED,
      },
    });
    linkId = link.id;

    await db.click.createMany({
      data: clicks.map((click) => ({ ...click, linkId: link.id })),
    });

    const bos = await db.link.create({
      data: {
        slug: `${run}-bos`,
        destinationUrl: "https://example.com/bos",
        clerkUserId: BO,
      },
    });
    bosLinkId = bos.id;
  });

  afterAll(async () => {
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  describe("30 days", () => {
    it("totals exactly the four clicks inside the window", async () => {
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      // Clicks 1, 2, 3 and 4. Click 5 is one millisecond too early; click 6 is
      // a month too early.
      expect(stats.totalClicks).toBe(4);
      // Distinct hashes among those four: h1 (twice), h2, and click 4's NULL —
      // which `count(DISTINCT …)` ignores. So two, not three.
      expect(stats.uniqueVisitors).toBe(2);
      expect(stats.lastClickAt).toBe("2026-03-10T11:00:00.000Z");
      expect(stats.buckets).toBe(30);
      expect(stats.granularity).toBe("day");
      expect(stats.range).toBe("30d");
    });

    it("includes a click exactly on the boundary and excludes the one before it", async () => {
      /*
       * `ts >= start`, from both sides, which is the whole off-by-one. Click 4
       * sits exactly at 2026-02-09T00:00:00Z and click 5 one millisecond
       * earlier. A `>` instead of `>=` loses click 4 and nothing else — a
       * total of 3 where the fixture says 4.
       */
      const stats = await getStats(db, ANA, linkId, "30d", NOW);
      const days = stats.series.map((point) => point.at);

      expect(days).toContain("2026-02-09T00:00:00.000Z");
      expect(days).not.toContain("2026-02-08T00:00:00.000Z");
    });

    it("returns a SPARSE series, so the client's gap-filling has gaps to fill", async () => {
      /*
       * §6 fills gaps client-side against `buckets`. Three buckets have
       * clicks; the twenty-seven quiet days between 10 February and 8 March
       * are ABSENT rather than zero. A dense series here would leave that
       * gap-filling untested until the real chart rendered it.
       */
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      expect(stats.series).toEqual([
        { at: "2026-02-09T00:00:00.000Z", clicks: 1 },
        { at: "2026-03-09T00:00:00.000Z", clicks: 1 },
        { at: "2026-03-10T00:00:00.000Z", clicks: 2 },
      ]);
      expect(stats.series.length).toBeLessThan(stats.buckets);
    });

    it("sums its series to its own total", async () => {
      // The two numbers the page shows side by side. They come from separate
      // queries, which is why they run in one transaction — and why this
      // assertion exists rather than being assumed.
      const stats = await getStats(db, ANA, linkId, "30d", NOW);
      const summed = stats.series.reduce((n, point) => n + point.clicks, 0);

      expect(summed).toBe(stats.totalClicks);
    });

    it("labels a missing referrer `direct` and missing data `Unknown`", async () => {
      /*
       * The distinction §6 specifies for referrers and this project needs for
       * the other two. A click with no referrer is not missing data — it is a
       * direct visit, and for a short link it is the largest honest bucket. A
       * missing country or device IS missing data, and since step 8 there is no
       * bot column, so `Unknown` is where a link previewer shows up.
       */
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      // Clicks 2 and 4 have no referrer; 1 has google, 3 has HN.
      expect(byName(stats.referrers)).toEqual({
        direct: 2,
        "google.com": 1,
        "news.ycombinator.com": 1,
      });
      // Clicks 1 and 2 are mobile, 3 is desktop, 4 is null.
      expect(byName(stats.devices)).toEqual({
        mobile: 2,
        desktop: 1,
        Unknown: 1,
      });
      expect(byName(stats.countries)).toEqual({ GB: 2, US: 1, Unknown: 1 });
    });

    it("orders every breakdown biggest first", async () => {
      /*
       * This fixture has no aggregate row — twelve-plus groups are what
       * produce one — so a plain descending sort is the whole rule HERE.
       * `contract.db.test.ts` carries the general version, which exempts the
       * trailing "Other …" row: it stays last however large it is, and
       * asserting a plain sort there failed against the mock on every range.
       */
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      for (const rows of [stats.referrers, stats.devices, stats.countries]) {
        expect(rows.at(-1)?.name.startsWith("Other ")).not.toBe(true);
        const counts = rows.map((row) => row.clicks);
        expect([...counts].sort((a, b) => b - a)).toEqual(counts);
      }
    });
  });

  describe("24 hours", () => {
    it("narrows the window as well as changing the bucket", async () => {
      /*
       * The window runs from 13:00 yesterday, so click 3 at 08:00 yesterday is
       * out. A change that switched granularity to `hour` and left the span at
       * thirty days would pass a test that only checked `granularity`, and
       * would draw a chart whose 24 buckets held a month of traffic.
       */
      const stats = await getStats(db, ANA, linkId, "24h", NOW);

      expect(stats.granularity).toBe("hour");
      expect(stats.buckets).toBe(24);
      expect(stats.totalClicks).toBe(2); // clicks 1 and 2 only
      expect(stats.uniqueVisitors).toBe(1); // both are h1
      expect(stats.series).toEqual([
        { at: "2026-03-10T10:00:00.000Z", clicks: 1 },
        { at: "2026-03-10T11:00:00.000Z", clicks: 1 },
      ]);
    });
  });

  describe("all time", () => {
    it("is capped at 45 days, so the oldest click falls outside it", async () => {
      /*
       * THE CAP, AND IT BITES ON THIS FIXTURE. The link was created on 10
       * January and `NOW` is 10 March — 60 days — so "all time" shows the most
       * recent 45 of them, starting 25 January. Click 6, on 15 January, is
       * therefore OUT.
       *
       * These numbers were 60 and 6 until a review found the cap missing: the
       * mock has had it since step 2 and the page's caption says "up to 45" in
       * words, so an uncapped endpoint drew a chart the UI had already
       * described differently.
       */
      const stats = await getStats(db, ANA, linkId, "all", NOW);

      expect(stats.buckets).toBe(45);
      expect(stats.start).toBe("2026-01-25T00:00:00.000Z");
      // Clicks 1–5. Click 6 (15 January) predates the capped window.
      expect(stats.totalClicks).toBe(5);
      // h1 (twice), h2, h3 — and click 4's NULL, which DISTINCT ignores.
      expect(stats.uniqueVisitors).toBe(3);
      expect(stats.granularity).toBe("day");
    });

    it("has a bucket for every day inside the capped window that saw a click", async () => {
      const stats = await getStats(db, ANA, linkId, "all", NOW);

      // No 2026-01-15 — that is the capped-out click, and its absence here is
      // what proves the window moved rather than merely the count changing.
      expect(stats.series.map((point) => point.at)).toEqual([
        "2026-02-08T00:00:00.000Z",
        "2026-02-09T00:00:00.000Z",
        "2026-03-09T00:00:00.000Z",
        "2026-03-10T00:00:00.000Z",
      ]);
    });
  });

  describe("a link with no clicks in the range", () => {
    it("answers zeroes and an empty series rather than failing", async () => {
      // The empty state the design draws. `max(ts)` over no rows is NULL, and
      // a `null` here is what the page renders as "no clicks yet".
      const stats = await getStats(db, BO, bosLinkId, "30d", NOW);

      expect(stats.totalClicks).toBe(0);
      expect(stats.uniqueVisitors).toBe(0);
      expect(stats.lastClickAt).toBe(null);
      expect(stats.series).toEqual([]);
      expect(stats.referrers).toEqual([]);
    });
  });

  describe("a link that is not yours", () => {
    it("answers 404, the same as one that does not exist", async () => {
      // §7 makes analytics owner-only, and a 403 would confirm the id exists.
      const error = await getStats(db, ANA, bosLinkId, "30d", NOW).catch(
        (caught: unknown) => caught,
      );

      expect(isApiError(error)).toBe(true);
      if (!isApiError(error)) return;
      expect(error.code).toBe("not-found");
      expect(error.status).toBe(404);
    });
  });

  describe("the breakdowns' remainder row", () => {
    it("accounts for every click when there are more groups than rows", async () => {
      /*
       * §6 caps each breakdown at ten rows and `BreakdownTable` computes each
       * row's share against `totalClicks` — so without an aggregate row the
       * percentages silently sum to less than 100 and the missing traffic is
       * invisible. The mock emitted "Other sources" from step 2; the real
       * endpoint dropped it until a review noticed.
       *
       * Twelve distinct referrers, so two fall outside the limit.
       */
      const many = await db.link.create({
        data: {
          slug: `${run}-many`,
          destinationUrl: "https://example.com/many",
          clerkUserId: ANA,
        },
      });

      // Host N gets N clicks, so the two smallest are the ones cut.
      await db.click.createMany({
        data: Array.from({ length: 12 }).flatMap((_unused, index) =>
          Array.from({ length: index + 1 }).map(() => ({
            linkId: many.id,
            ts: new Date("2026-03-10T09:00:00.000Z"),
            referrerHost: `host${index}.example`,
          })),
        ),
      });

      const stats = await getStats(db, ANA, many.id, "30d", NOW);

      // 1 + 2 + … + 12 = 78 clicks over twelve hosts.
      expect(stats.totalClicks).toBe(78);
      // Ten named rows plus the aggregate.
      expect(stats.referrers).toHaveLength(11);
      // Hosts 0 and 1 are the smallest: 1 + 2 = 3.
      expect(stats.referrers.at(-1)).toEqual({
        name: "Other sources",
        clicks: 3,
      });
      // THE PROPERTY THAT MATTERS: the table accounts for every click.
      const shown = stats.referrers.reduce((n, row) => n + row.clicks, 0);
      expect(shown).toBe(stats.totalClicks);
    });

    it("adds no row when the groups already fit", async () => {
      // An aggregate row of zero would render as a real row saying "Other
      // sources 0%", which is worse than no row.
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      expect(stats.referrers.map((row) => row.name)).not.toContain(
        "Other sources",
      );
      expect(stats.countries.map((row) => row.name)).not.toContain(
        "Other countries",
      );
    });
  });

  it("runs its aggregates at REPEATABLE READ, not the default", async () => {
    /*
     * THE ONE PROPERTY THAT CANNOT BE MUTATION-TESTED without concurrency, so
     * it is asserted directly against the database instead.
     *
     * It matters because the first attempt at it did nothing: the array form
     * `$transaction([...], { isolationLevel })` accepts the option and
     * silently discards it — measured, `SHOW transaction_isolation` answered
     * `read committed` from inside it. Under READ COMMITTED each STATEMENT
     * takes its own snapshot, so `totalClicks` and the series sum can
     * disagree, which is exactly what `getStats` claims they cannot.
     *
     * This test is the guard against the batch form being reintroduced for
     * its one fewer round trip.
     */
    const level = await db.$transaction(
      async (tx) =>
        tx.$queryRaw<
          { transaction_isolation: string }[]
        >`SHOW transaction_isolation`,
      { isolationLevel: "RepeatableRead" },
    );

    expect(level[0]?.transaction_isolation).toBe("repeatable read");

    // And the default really is the weaker one, so the assertion above is
    // testing something rather than restating a default.
    const fallback = await db.$transaction(
      async (tx) =>
        tx.$queryRaw<
          { transaction_isolation: string }[]
        >`SHOW transaction_isolation`,
    );
    expect(fallback[0]?.transaction_isolation).toBe("read committed");
  });

  describe("cross-checked against SQL written a different way", () => {
    /*
     * STEP 10's ACCEPTANCE, WORD FOR WORD: "every number matches a count
     * written by hand in SQL".
     *
     * The tests above compare against literals computed by hand from the
     * fixture, which catches a wrong aggregate. They cannot catch a wrong
     * WINDOW as well, because the same reasoning produced both the fixture's
     * placement and the expected numbers.
     *
     * So these queries are written DIFFERENTLY on purpose — `BETWEEN` rather
     * than `>=`, a subquery rather than `count(DISTINCT …)`, `to_char`
     * grouping rather than `date_trunc` — and compared to what `getStats`
     * returns. Two formulations agreeing is evidence; one formulation agreeing
     * with itself is not.
     */
    it("totals the same as a BETWEEN over the same window", async () => {
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      const [hand] = await db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n
        FROM tiny_url.clicks
        WHERE link_id = ${linkId}
          AND ts BETWEEN ${new Date(stats.start)} AND ${NOW}
      `;

      expect(hand?.n).toBe(stats.totalClicks);
    });

    it("counts the same uniques as a subquery over distinct hashes", async () => {
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      const [hand] = await db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n
        FROM (
          SELECT ip_hash
          FROM tiny_url.clicks
          WHERE link_id = ${linkId}
            AND ts >= ${new Date(stats.start)}
            AND ip_hash IS NOT NULL
          GROUP BY ip_hash
        ) AS visitors
      `;

      expect(hand?.n).toBe(stats.uniqueVisitors);
    });

    it("buckets the same days as `to_char` grouping", async () => {
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      const hand = await db.$queryRaw<{ day: string; n: number }[]>`
        SELECT to_char(ts AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
               count(*)::int                                AS n
        FROM tiny_url.clicks
        WHERE link_id = ${linkId}
          AND ts >= ${new Date(stats.start)}
        GROUP BY 1
        ORDER BY 1
      `;

      // `date_trunc` and `to_char` are different functions reaching the same
      // calendar day; if the series disagreed with this, one of them is
      // reading a different timezone.
      expect(
        stats.series.map((point) => ({
          day: point.at.slice(0, 10),
          n: point.clicks,
        })),
      ).toEqual(hand);
    });

    it("breaks down referrers the same as a hand-written GROUP BY", async () => {
      const stats = await getStats(db, ANA, linkId, "30d", NOW);

      const hand = await db.$queryRaw<{ name: string; n: number }[]>`
        SELECT CASE WHEN referrer_host IS NULL THEN 'direct' ELSE referrer_host END AS name,
               count(*)::int AS n
        FROM tiny_url.clicks
        WHERE link_id = ${linkId}
          AND ts >= ${new Date(stats.start)}
        GROUP BY 1
      `;

      const asMap = Object.fromEntries(hand.map((row) => [row.name, row.n]));
      expect(byName(stats.referrers)).toEqual(asMap);
    });
  });

  it("returns numbers, not BigInts", async () => {
    /*
     * `count(*)` in Postgres is `bigint`, which the driver hands back as a
     * JavaScript BigInt — and `JSON.stringify` THROWS on one, so a route
     * returning it answers 500. Measured before writing the SQL, which is why
     * every count is cast with `::int` at the source rather than converted by
     * each caller.
     */
    const stats = await getStats(db, ANA, linkId, "30d", NOW);

    expect(typeof stats.totalClicks).toBe("number");
    expect(typeof stats.uniqueVisitors).toBe("number");
    expect(typeof stats.series[0]?.clicks).toBe("number");
    expect(typeof stats.referrers[0]?.clicks).toBe("number");
    // The assertion that actually fails on a BigInt.
    expect(() => JSON.stringify(stats)).not.toThrow();
  });
});

describe.runIf(!ENABLED)("the stats aggregates", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

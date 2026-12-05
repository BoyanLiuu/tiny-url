// @vitest-environment node

import "dotenv/config";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { configureMock, mockGetStats, MOCK_OWNER_ID } from "@/lib/api/mock";
import type { LinkRange, Stats } from "@/lib/api/types";
import { db } from "@/lib/db/client";
import { getStats } from "@/lib/stats/queries";

/**
 * THE FIXTURE AND THE ENDPOINT ANSWER THE SAME SHAPE.
 *
 * Why this file exists: the analytics page's own tests render against
 * `mockGetStats`, so they prove the page can display THE MOCK'S output.
 * Nothing proved the mock's output still resembles the real endpoint's — and
 * if the two drift, every page test stays green while the real page breaks.
 * That is the exact failure this project has now hit four times (the seam at
 * step 7, `getStats` half-real at step 7, the `ALL_TIME_DAYS` cap at step 9,
 * `MOCK_HOST` at step 9), so it is worth a test rather than a convention.
 *
 * It asserts the CONTRACT, not the values. The mock invents traffic and the
 * database has whatever the fixture put there; demanding equal numbers would
 * be demanding the mock be the database. What must match is the shape, the
 * types, and the invariants the page relies on when it renders.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZc${Date.now().toString(36)}`;

const NOW = new Date("2026-03-10T12:00:00.000Z");
const RANGES: LinkRange[] = ["24h", "7d", "30d", "all"];

let linkId = "";

/** Every invariant the page leans on, checked the same way for both sources. */
const assertContract = (stats: Stats, range: LinkRange, label: string) => {
  const where = `${label} / ${range}`;

  // The keys the page reads, with the types it reads them as.
  expect(stats.range, where).toBe(range);
  expect(stats.granularity, where).toBe(range === "24h" ? "hour" : "day");
  expect(typeof stats.buckets, where).toBe("number");
  expect(stats.buckets, where).toBeGreaterThan(0);
  expect(typeof stats.totalClicks, where).toBe("number");
  expect(typeof stats.uniqueVisitors, where).toBe("number");

  // `start` must be a real instant: the chart lays its whole axis from it.
  expect(Number.isNaN(new Date(stats.start).getTime()), where).toBe(false);

  // Null or an instant, never an empty string — the page branches on `=== null`.
  if (stats.lastClickAt !== null) {
    expect(Number.isNaN(new Date(stats.lastClickAt).getTime()), where).toBe(
      false,
    );
  }

  // SPARSE, which is §6's division of labour: a bucket with no clicks is
  // absent and `fillGaps` supplies the zero. A dense series from either
  // source would leave that untested.
  expect(stats.series.length, where).toBeLessThanOrEqual(stats.buckets);
  for (const point of stats.series) {
    expect(Number.isNaN(new Date(point.at).getTime()), where).toBe(false);
    expect(typeof point.clicks, where).toBe("number");
  }

  // Oldest first, which is the order the axis reads.
  const times = stats.series.map((point) => new Date(point.at).getTime());
  expect(
    [...times].sort((a, b) => a - b),
    where,
  ).toEqual(times);

  // Every bucket is inside the window.
  for (const at of times) {
    expect(at, where).toBeGreaterThanOrEqual(new Date(stats.start).getTime());
  }

  for (const rows of [stats.referrers, stats.countries, stats.devices]) {
    /*
     * BIGGEST FIRST — EXCEPT THE AGGREGATE ROW, WHICH IS LAST HOWEVER LARGE.
     *
     * This test first asserted a plain descending sort and the mock failed it
     * on every range: its "Other sources" row holds 13 of 120 clicks and sits
     * after rows of 10 and 8. That is deliberate in both sources, and the
     * mock's comment says why — sorted with the rest, a bucket of everything
     * else lands mid-table and reads as a source of its own.
     *
     * So the rule is two rules, and the real endpoint only passed the wrong
     * version because this fixture's remainder happened to be the smallest.
     * The assertion was the thing that was wrong.
     */
    const aggregate = rows.at(-1)?.name.startsWith("Other ") === true;
    const named = aggregate ? rows.slice(0, -1) : rows;

    const counts = named.map((row) => row.clicks);
    const sorted = [...counts].sort((a, b) => b - a);
    expect(sorted, where).toEqual(counts);

    for (const row of rows) {
      expect(typeof row.name, where).toBe("string");
      expect(row.name, where).not.toBe("");
      expect(typeof row.clicks, where).toBe("number");
    }

    /*
     * THE INVARIANT `BreakdownTable` DEPENDS ON: it computes each row's share
     * against `totalClicks`, so the rows must account for all of them or the
     * percentages silently sum to less than 100.
     *
     * Over `rows`, NOT `counts` — `counts` excludes the aggregate row for the
     * ordering check above, and reusing it here subtracted that row from the
     * total and reported the fixture as 2 clicks short. The sum is over every
     * row the table renders. This is what the real
     * endpoint was missing until review found it, and what the mock's "Other
     * sources" row has always provided.
     */
    const shown = rows.reduce((sum, row) => sum + row.clicks, 0);
    expect(shown, where).toBe(stats.totalClicks);
  }
};

describe.runIf(ENABLED)("the stats contract", () => {
  beforeAll(async () => {
    /*
     * The fixture sleeps 400ms per call by default, to make loading states
     * reachable in the browser. The loops below call it twenty times, which
     * is eight seconds against a five-second timeout — so the first run of
     * these two tests failed on the clock rather than on an assertion.
     */
    configureMock({ latencyMs: 0 });

    const link = await db.link.create({
      data: {
        slug: `${run}-contract`,
        destinationUrl: "https://example.com/contract",
        clerkUserId: MOCK_OWNER_ID,
        createdAt: new Date("2026-02-20T00:00:00.000Z"),
      },
    });
    linkId = link.id;

    /*
     * Enough variety that the invariants have something to bite on: more than
     * one bucket, more than one referrer, a null in every nullable column, and
     * a repeated `ip_hash` so uniques and totals differ.
     */
    await db.click.createMany({
      data: [
        {
          linkId: link.id,
          ts: new Date("2026-03-10T09:00:00.000Z"),
          referrerHost: "google.com",
          country: "GB",
          deviceType: "mobile",
          ipHash: "c1",
        },
        {
          linkId: link.id,
          ts: new Date("2026-03-10T10:00:00.000Z"),
          referrerHost: "google.com",
          country: "GB",
          deviceType: "mobile",
          ipHash: "c1",
        },
        {
          linkId: link.id,
          ts: new Date("2026-03-09T10:00:00.000Z"),
          referrerHost: null,
          country: null,
          deviceType: null,
          ipHash: null,
        },
        {
          linkId: link.id,
          ts: new Date("2026-02-25T10:00:00.000Z"),
          referrerHost: "news.ycombinator.com",
          country: "US",
          deviceType: "desktop",
          ipHash: "c2",
        },
      ],
    });
  });

  afterAll(async () => {
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it.each(RANGES)(
    "the real endpoint honours the contract for %s",
    async (range) => {
      const stats = await getStats(db, MOCK_OWNER_ID, linkId, range, NOW);
      assertContract(stats, range, "real");
    },
  );

  /*
   * EVERY SEEDED LINK, NOT JUST THE FIRST. This probed `lnk_1` only, whose
   * volume is large enough that the apportionment never reaches a rounding
   * edge — so the invariants it asserts could not catch any of the three
   * defects a review then found in the mock's breakdown code. The low-click
   * links are where "every row rounds to zero" and "the aggregate row rounds
   * away" actually happen, which is what the contract is for.
   */
  const SEEDED = ["lnk_1", "lnk_2", "lnk_3", "lnk_4", "lnk_5"] as const;
  const CASES = SEEDED.flatMap((id) =>
    RANGES.map((range) => [id, range] as const),
  );

  it.each(CASES)(
    "the mock honours the same contract for %s / %s",
    async (id, range) => {
      /*
       * `mockGetStats` takes the fixture's own seeded ids, not this link — the
       * point is that whatever it invents obeys the same rules, so the page
       * cannot be built against a shape the endpoint will not send.
       */
      const stats = await mockGetStats(id, range);
      assertContract(stats, range, `mock ${id}`);
    },
  );

  it("never shows a total with an empty breakdown beside it", async () => {
    /*
     * The case the apportionment exists for, stated as what the reader sees
     * rather than as arithmetic: a one-click window where every row rounded
     * away left the page showing "1 click" next to "Nothing to show for this
     * range". A table of no rows is only honest when the total is zero.
     */
    for (const id of SEEDED) {
      for (const range of RANGES) {
        const stats = await mockGetStats(id, range);
        if (stats.totalClicks === 0) continue;
        expect(stats.referrers.length, `${id} / ${range}`).toBeGreaterThan(0);
        expect(stats.devices.length, `${id} / ${range}`).toBeGreaterThan(0);
      }
    }
  });

  it("never emits a zero row", async () => {
    // "Other sources / 0 / 0%" is a line that says nothing, and the overshoot
    // branch of my first fix produced exactly that.
    for (const id of SEEDED) {
      for (const range of RANGES) {
        const stats = await mockGetStats(id, range);
        for (const rows of [stats.referrers, stats.countries, stats.devices]) {
          for (const row of rows) {
            expect(
              row.clicks,
              `${id} / ${range} / ${row.name}`,
            ).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it("both answer the same set of keys", async () => {
    /*
     * The cheapest and most direct version of the question: a field added to
     * one and not the other is how `Stats.start` nearly shipped with the chart
     * reading `undefined` in tests that passed.
     */
    const real = await getStats(db, MOCK_OWNER_ID, linkId, "30d", NOW);
    const mock = await mockGetStats("lnk_1", "30d");

    expect(Object.keys(real).sort()).toEqual(Object.keys(mock).sort());
  });
});

describe.runIf(!ENABLED)("the stats contract", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

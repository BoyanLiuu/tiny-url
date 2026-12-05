import { describe, expect, it } from "vitest";

import {
  ALL_TIME_MAX_DAYS,
  granularityFor,
  parseRange,
  statsWindow,
} from "@/lib/stats/window";

/**
 * The window, which is where step 9's off-by-one lives. §6, step 9.
 *
 * Every test here injects `now`, because a clock near today cannot tell an
 * injected clock from the wall clock — this project has already shipped one
 * test that passed for that reason. The times below are deliberately awkward:
 * mid-hour, mid-day, across a month boundary, across a year, and on a leap
 * day.
 */

const CREATED = new Date("2026-01-01T00:00:00.000Z");

describe("granularityFor", () => {
  it("is by hour for 24h and by day for everything longer", () => {
    // The chart needs to know which: an hour label and a date label are not
    // interchangeable.
    expect(granularityFor("24h")).toBe("hour");
    expect(granularityFor("7d")).toBe("day");
    expect(granularityFor("30d")).toBe("day");
    expect(granularityFor("all")).toBe("day");
  });
});

describe("the 24-hour window", () => {
  it("is 24 hour buckets ending with the hour in progress", () => {
    const { start, buckets, granularity } = statsWindow(
      "24h",
      new Date("2026-03-10T14:37:12.500Z"),
      CREATED,
    );

    // 14:37 belongs to the 14:00 bucket, and 23 whole hours precede it.
    expect(start.toISOString()).toBe("2026-03-09T15:00:00.000Z");
    expect(buckets).toBe(24);
    expect(granularity).toBe("hour");
  });

  it("aligns to the hour even at the top of one", () => {
    // The boundary case: at exactly 14:00:00.000 the current bucket is 14:00,
    // not 13:00. A `<=` in the truncation would shift the whole chart an hour.
    expect(
      statsWindow(
        "24h",
        new Date("2026-03-10T14:00:00.000Z"),
        CREATED,
      ).start.toISOString(),
    ).toBe("2026-03-09T15:00:00.000Z");
  });

  it("crosses midnight without losing a bucket", () => {
    expect(
      statsWindow(
        "24h",
        new Date("2026-03-10T00:30:00.000Z"),
        CREATED,
      ).start.toISOString(),
    ).toBe("2026-03-09T01:00:00.000Z");
  });
});

describe("the day-bucketed windows", () => {
  it("counts 30d as 30 calendar days including today", () => {
    /*
     * The arithmetic worth pinning. 30 buckets means 29 days BEFORE today, not
     * 30 — the classic fencepost, and the one that makes a chart's first bar
     * belong to a day the window does not cover.
     */
    const { start, buckets } = statsWindow(
      "30d",
      new Date("2026-03-10T14:37:00.000Z"),
      CREATED,
    );

    expect(start.toISOString()).toBe("2026-02-09T00:00:00.000Z");
    expect(buckets).toBe(30);
  });

  it("counts 7d as 7 calendar days including today", () => {
    const { start, buckets } = statsWindow(
      "7d",
      new Date("2026-03-10T14:37:00.000Z"),
      CREATED,
    );

    expect(start.toISOString()).toBe("2026-03-04T00:00:00.000Z");
    expect(buckets).toBe(7);
  });

  it("starts at midnight, not at the current time of day", () => {
    /*
     * Calendar-aligned, not rolling, which is the decision §6 left ambiguous:
     * its series snippet is calendar (`current_date - 29`) and its referrers
     * snippet is rolling (`now() - interval '30 days'`). A rolling start of
     * `14:37` would give 31 buckets, two of them partial, and `buckets: 30`
     * would be a lie the client pads against.
     */
    const { start } = statsWindow(
      "30d",
      new Date("2026-03-10T23:59:59.999Z"),
      CREATED,
    );

    expect(start.toISOString()).toBe("2026-02-09T00:00:00.000Z");
  });

  it("crosses a month boundary correctly", () => {
    // 7 days back from 2 March is 24 February, which only arithmetic on
    // instants gets right without thinking about month lengths.
    expect(
      statsWindow(
        "7d",
        new Date("2026-03-02T09:00:00.000Z"),
        CREATED,
      ).start.toISOString(),
    ).toBe("2026-02-24T00:00:00.000Z");
  });

  it("crosses a year boundary correctly", () => {
    expect(
      statsWindow(
        "7d",
        new Date("2026-01-03T09:00:00.000Z"),
        CREATED,
      ).start.toISOString(),
    ).toBe("2025-12-28T00:00:00.000Z");
  });

  it("handles a leap day", () => {
    // 2028 is a leap year: 7 days back from 2 March is 25 February, because
    // the 29th exists.
    expect(
      statsWindow(
        "7d",
        new Date("2028-03-02T09:00:00.000Z"),
        CREATED,
      ).start.toISOString(),
    ).toBe("2028-02-25T00:00:00.000Z");
  });
});

describe("the all-time window", () => {
  it("starts on the day the link was created", () => {
    // §7: only the server can say how long "all time" is, which is why this
    // takes the link's creation time rather than a constant.
    const { start, buckets } = statsWindow(
      "all",
      new Date("2026-03-10T14:00:00.000Z"),
      new Date("2026-03-01T17:45:00.000Z"),
    );

    expect(start.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(buckets).toBe(10); // 1 March to 10 March inclusive
  });

  it("is one bucket for a link created today", () => {
    const { start, buckets } = statsWindow(
      "all",
      new Date("2026-03-10T23:00:00.000Z"),
      new Date("2026-03-10T08:00:00.000Z"),
    );

    expect(start.toISOString()).toBe("2026-03-10T00:00:00.000Z");
    expect(buckets).toBe(1);
  });

  it("spans a daylight-saving change without dropping or doubling a day", () => {
    /*
     * The reason the arithmetic is on epoch milliseconds and UTC rather than
     * on local calendar fields. Europe/London moved to BST on 29 March 2026,
     * so a local-time implementation of "how many days between these" returns
     * 22.958… for this span and floors to the wrong count. In UTC every day is
     * 86 400 000 ms and the answer is exact.
     */
    const { buckets } = statsWindow(
      "all",
      new Date("2026-04-05T12:00:00.000Z"),
      new Date("2026-03-14T12:00:00.000Z"),
    );

    expect(buckets).toBe(23); // 14 March to 5 April inclusive
  });

  it("CAPS the window, so an old link does not draw hundreds of bars", () => {
    /*
     * The regression a review found: this shipped without the cap the mock has
     * had since step 2, and the detail page's caption says in words "Every day
     * since it was made, UP TO 45". A link a year old answered 365 buckets and
     * drew 365 bars in the width of thirty — a solid block, not a reading.
     */
    const { start, buckets } = statsWindow(
      "all",
      new Date("2026-03-10T12:00:00.000Z"),
      new Date("2024-01-01T00:00:00.000Z"),
    );

    expect(buckets).toBe(ALL_TIME_MAX_DAYS);
    // The window is the most RECENT stretch, not the oldest: 44 days before
    // today, which is what the caption promises.
    expect(start.toISOString()).toBe("2026-01-25T00:00:00.000Z");
  });

  it("does not cap a link younger than the limit", () => {
    // The other half — the cap must not flatten every link to 45.
    const { buckets } = statsWindow(
      "all",
      new Date("2026-03-10T12:00:00.000Z"),
      new Date("2026-03-01T00:00:00.000Z"),
    );

    expect(buckets).toBe(10);
  });

  it("never returns fewer than one bucket", () => {
    // A link created in the future — clock skew, or a seeded fixture — must
    // not produce a negative count, which would reach the chart as an
    // invisible series rather than as an error.
    const { buckets } = statsWindow(
      "all",
      new Date("2026-03-10T00:00:00.000Z"),
      new Date("2026-04-01T00:00:00.000Z"),
    );

    expect(buckets).toBe(1);
  });
});

describe("parseRange", () => {
  it("accepts the four ranges §7 documents", () => {
    for (const range of ["24h", "7d", "30d", "all"] as const) {
      expect(parseRange(range)).toBe(range);
    }
  });

  it("defaults to 30d when the parameter is absent", () => {
    // The design's default screen, and what the dashboard links to.
    expect(parseRange(null)).toBe("30d");
    expect(parseRange("")).toBe("30d");
  });

  it("REFUSES an unknown range rather than coercing it", () => {
    /*
     * The branch this function exists for. Falling back to `30d` here would
     * answer 200 with numbers that do not describe what was asked — and step
     * 9's whole premise is that a wrong range is the one error a chart renders
     * convincingly.
     *
     * It is tested here and not over HTTP because the route's 401 fires first,
     * so there is no way to reach this branch through a request without a
     * session.
     */
    expect(parseRange("90d")).toBe(null);
    expect(parseRange("30D")).toBe(null);
    expect(parseRange("all-time")).toBe(null);
    expect(parseRange("1 OR 1=1")).toBe(null);
  });
});

import { describe, expect, it } from "vitest";

import { fillGaps } from "@/components/clicks-chart";
import type { SeriesPoint } from "@/lib/api/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const NOW = new Date("2026-11-30T12:34:56.000Z").getTime();

const dayAgo = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

/**
 * What the server would send as `Stats.start` for a window of `buckets`
 * ending at `now` — i.e. `statsWindow`'s answer, restated.
 *
 * `fillGaps` used to take `now` and lay the axis out backwards from it. It
 * takes the window's START now, because the browser's clock is not the one the
 * series was computed against. These tests keep expressing their intent in
 * terms of "a window of N buckets ending today", and this is the translation.
 */
const startFor = (
  granularity: "hour" | "day",
  buckets: number,
  now: number,
) => {
  const step = granularity === "hour" ? HOUR_MS : DAY_MS;
  const latest = Math.floor(now / step) * step;
  return new Date(latest - (buckets - 1) * step).toISOString();
};

describe("filling the gaps §6 leaves to the client", () => {
  it("returns one point per bucket even when the API sent fewer", () => {
    const sparse: SeriesPoint[] = [
      { at: dayAgo(6), clicks: 4 },
      { at: dayAgo(2), clicks: 9 },
    ];

    const filled = fillGaps(sparse, "day", 7, startFor("day", 7, NOW));

    expect(filled).toHaveLength(7);
  });

  it("gives an absent day zero rather than skipping it", () => {
    const filled = fillGaps(
      [{ at: dayAgo(1), clicks: 5 }],
      "day",
      3,
      startFor("day", 3, NOW),
    );

    // A series that skipped quiet days would draw a week of activity over a
    // week where almost nothing happened — the lie the plan names.
    expect(filled.map((point) => point.clicks)).toEqual([0, 5, 0]);
  });

  it("keeps the clicks the API did send, against the right bucket", () => {
    const filled = fillGaps(
      [{ at: dayAgo(2), clicks: 42 }],
      "day",
      5,
      startFor("day", 5, NOW),
    );
    const nonZero = filled.filter((point) => point.clicks > 0);

    expect(nonZero).toHaveLength(1);
    expect(nonZero[0].clicks).toBe(42);
  });

  it("ends at the present bucket, so the last column is now", () => {
    const filled = fillGaps([], "day", 4, startFor("day", 4, NOW));
    const last = new Date(filled[filled.length - 1].at).getTime();

    expect(NOW - last).toBeLessThan(DAY_MS);
  });

  it("runs oldest to newest, which is the order the axis reads", () => {
    const times = fillGaps([], "day", 10, startFor("day", 10, NOW)).map(
      (point) => new Date(point.at).getTime(),
    );

    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("fills hours for the 24-hour range, not days", () => {
    const filled = fillGaps([], "hour", 24, startFor("hour", 24, NOW));
    const first = new Date(filled[0].at).getTime();
    const last = new Date(filled[filled.length - 1].at).getTime();

    expect(filled).toHaveLength(24);
    expect(last - first).toBe(23 * HOUR_MS);
  });

  it("buckets an hourly point by its hour, not its day", () => {
    const threeHoursAgo = new Date(NOW - 3 * HOUR_MS).toISOString();
    const filled = fillGaps(
      [{ at: threeHoursAgo, clicks: 7 }],
      "hour",
      6,
      startFor("hour", 6, NOW),
    );

    expect(filled.filter((point) => point.clicks > 0)).toHaveLength(1);
    // Bucketed by day it would have landed on every hour of today at once.
    expect(filled.map((point) => point.clicks)).toEqual([0, 0, 7, 0, 0, 0]);
  });

  it("sums two points that land in the same bucket", () => {
    // The contract is one point per bucket, so this should not arrive — and
    // if it does, losing one silently is worse than a bar that is too tall.
    const now = Date.UTC(2026, 10, 20, 12);
    const filled = fillGaps(
      [
        { at: new Date(Date.UTC(2026, 10, 20, 3)).toISOString(), clicks: 4 },
        { at: new Date(Date.UTC(2026, 10, 20, 9)).toISOString(), clicks: 6 },
      ],
      "day",
      1,
      startFor("day", 1, now),
    );

    expect(filled).toEqual([
      { at: new Date(Date.UTC(2026, 10, 20)).toISOString(), clicks: 10 },
    ]);
  });

  it("drops a point older than the window rather than stretching it", () => {
    const filled = fillGaps(
      [{ at: dayAgo(40), clicks: 99 }],
      "day",
      7,
      startFor("day", 7, NOW),
    );

    expect(filled).toHaveLength(7);
    expect(filled.every((point) => point.clicks === 0)).toBe(true);
  });
});

describe("the axis follows the server's window, not the browser's clock", () => {
  it("lays the axis out from `start`, whatever the local clock says", () => {
    /*
     * THE PROPERTY THE SIGNATURE CHANGE BUYS. The server picked this window;
     * the browser's clock is a different clock, minutes out on a laptop that
     * has been asleep and an hour out across a boundary crossed between the
     * response arriving and React rendering it.
     *
     * Before, the axis was generated backwards from `Date.now()` — so a
     * response computed at 11:59 and rendered at 12:00 lost its oldest bucket
     * entirely and gained an empty one at the far end.
     */
    const start = "2026-11-24T00:00:00.000Z";
    const filled = fillGaps(
      [{ at: "2026-11-24T00:00:00.000Z", clicks: 3 }],
      "day",
      7,
      start,
    );

    expect(filled).toHaveLength(7);
    // The oldest bucket IS the start, and it kept its clicks.
    expect(filled[0]).toEqual({ at: start, clicks: 3 });
    expect(filled[6].at).toBe("2026-11-30T00:00:00.000Z");
  });

  it("keeps the oldest bucket's clicks across an hour boundary", () => {
    /*
     * The concrete regression, written as the scenario rather than the
     * mechanism: an hourly window whose oldest bucket holds the only clicks.
     * Laying the axis out from a clock one hour later drops exactly that
     * bucket, and the chart renders all-zero with the total still showing 5.
     */
    const filled = fillGaps(
      [{ at: "2026-11-30T06:00:00.000Z", clicks: 5 }],
      "hour",
      24,
      "2026-11-30T06:00:00.000Z",
    );

    expect(filled[0]).toEqual({ at: "2026-11-30T06:00:00.000Z", clicks: 5 });
    expect(filled.reduce((n, point) => n + point.clicks, 0)).toBe(5);
  });
});

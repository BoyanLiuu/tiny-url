import { describe, expect, it } from "vitest";

import { fillGaps } from "@/components/clicks-chart";
import type { SeriesPoint } from "@/lib/api/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const NOW = new Date("2026-11-30T12:34:56.000Z").getTime();

const dayAgo = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

describe("filling the gaps §6 leaves to the client", () => {
  it("returns one point per bucket even when the API sent fewer", () => {
    const sparse: SeriesPoint[] = [
      { at: dayAgo(6), clicks: 4 },
      { at: dayAgo(2), clicks: 9 },
    ];

    const filled = fillGaps(sparse, "day", 7, NOW);

    expect(filled).toHaveLength(7);
  });

  it("gives an absent day zero rather than skipping it", () => {
    const filled = fillGaps([{ at: dayAgo(1), clicks: 5 }], "day", 3, NOW);

    // A series that skipped quiet days would draw a week of activity over a
    // week where almost nothing happened — the lie the plan names.
    expect(filled.map((point) => point.clicks)).toEqual([0, 5, 0]);
  });

  it("keeps the clicks the API did send, against the right bucket", () => {
    const filled = fillGaps([{ at: dayAgo(2), clicks: 42 }], "day", 5, NOW);
    const nonZero = filled.filter((point) => point.clicks > 0);

    expect(nonZero).toHaveLength(1);
    expect(nonZero[0].clicks).toBe(42);
  });

  it("ends at the present bucket, so the last column is now", () => {
    const filled = fillGaps([], "day", 4, NOW);
    const last = new Date(filled[filled.length - 1].at).getTime();

    expect(NOW - last).toBeLessThan(DAY_MS);
  });

  it("runs oldest to newest, which is the order the axis reads", () => {
    const times = fillGaps([], "day", 10, NOW).map((point) =>
      new Date(point.at).getTime(),
    );

    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("fills hours for the 24-hour range, not days", () => {
    const filled = fillGaps([], "hour", 24, NOW);
    const first = new Date(filled[0].at).getTime();
    const last = new Date(filled[filled.length - 1].at).getTime();

    expect(filled).toHaveLength(24);
    expect(last - first).toBe(23 * HOUR_MS);
  });

  it("buckets an hourly point by its hour, not its day", () => {
    const threeHoursAgo = new Date(NOW - 3 * HOUR_MS).toISOString();
    const filled = fillGaps([{ at: threeHoursAgo, clicks: 7 }], "hour", 6, NOW);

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
      now,
    );

    expect(filled).toEqual([
      { at: new Date(Date.UTC(2026, 10, 20)).toISOString(), clicks: 10 },
    ]);
  });

  it("drops a point older than the window rather than stretching it", () => {
    const filled = fillGaps([{ at: dayAgo(40), clicks: 99 }], "day", 7, NOW);

    expect(filled).toHaveLength(7);
    expect(filled.every((point) => point.clicks === 0)).toBe(true);
  });
});

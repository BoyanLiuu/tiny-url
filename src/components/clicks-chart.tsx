"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { SeriesGranularity, SeriesPoint } from "@/lib/api/types";

/** Reserved so the card does not change height when the data arrives. */
const CHART_HEIGHT = 300;

const HOUR_MS = 60 * 60 * 1000;

const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const CLICKS = new Intl.NumberFormat("en-GB");

/**
 * Fills the gaps the API leaves. §6: the series is sparse because a bucket with
 * no clicks is absent, and gaps are zero-filled here rather than in SQL.
 *
 * Skipping that is the lie the plan names — a chart that omits quiet days draws
 * a flat line of activity over a week where nothing happened.
 *
 * The range is generated from the bucket width, so 24 hours fills hours and
 * the longer ranges fill days.
 */
export const fillGaps = (
  series: SeriesPoint[],
  granularity: SeriesGranularity,
  buckets: number,
  /*
   * THE SERVER'S WINDOW START, NOT THE BROWSER'S CLOCK, and this parameter
   * used to be `now = Date.now()`.
   *
   * The axis was laid out `buckets` back from whatever time the BROWSER
   * thought it was, while the series came from a window the SERVER chose.
   * Those clocks are not the same one — minutes apart on a laptop that has
   * been asleep — so crossing an hour or a UTC midnight between the response
   * arriving and React rendering it shifted the whole axis by one bucket: the
   * oldest bucket's clicks fell outside the generated range and vanished, and
   * an empty bar appeared at the newest end. A review found it; the symptom
   * would have been a chart quietly missing its first bar.
   *
   * `Stats.start` exists for this, so the two always agree.
   */
  start: string,
): SeriesPoint[] => {
  const step = granularity === "hour" ? HOUR_MS : 24 * HOUR_MS;
  const byBucket = new Map<number, number>();

  for (const point of series) {
    const bucket = Math.floor(new Date(point.at).getTime() / step);
    // Added, not assigned: one bucket should arrive once, and if two ever do,
    // losing one silently is worse than a bar that is too tall.
    byBucket.set(bucket, (byBucket.get(bucket) ?? 0) + point.clicks);
  }

  const filled: SeriesPoint[] = [];
  const first = Math.floor(new Date(start).getTime() / step);
  for (let index = 0; index < buckets; index += 1) {
    const bucket = first + index;
    filled.push({
      at: new Date(bucket * step).toISOString(),
      clicks: byBucket.get(bucket) ?? 0,
    });
  }
  return filled;
};

export const ClicksChart = ({
  series,
  granularity,
  buckets,
  start,
}: {
  series: SeriesPoint[];
  granularity: SeriesGranularity;
  buckets: number;
  start: string;
}) => {
  const data = fillGaps(series, granularity, buckets, start);
  const format = granularity === "hour" ? TIME : DAY;

  return (
    <div className="flex flex-col gap-md rounded-stock bg-paper-2 p-lg">
      <div className="flex items-baseline justify-between">
        <h2 className="text-title">
          {granularity === "hour" ? "Clicks per hour" : "Clicks per day"}
        </h2>
        {/* Every label and tooltip is UTC, so the axis has to say so — a
            reader in another zone would otherwise assume their own. */}
        <span className="text-xs text-muted">UTC</span>
      </div>

      <div style={{ height: CHART_HEIGHT }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--color-rule)"
              strokeDasharray="0"
            />
            <XAxis
              dataKey="at"
              tickFormatter={(at: string) => format.format(new Date(at))}
              tick={{ fontSize: 11, fill: "var(--color-muted)" }}
              stroke="var(--color-rule-2)"
              interval="preserveStartEnd"
              minTickGap={28}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "var(--color-muted)" }}
              stroke="var(--color-rule-2)"
              width={44}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ fill: "var(--color-paper-3)" }}
              content={({ active, payload }) => {
                if (active !== true || payload === undefined) return null;
                const point = payload[0]?.payload as SeriesPoint | undefined;
                if (point === undefined) return null;
                return (
                  <div className="rounded-input bg-cotton px-sm py-2xs text-xs shadow-card">
                    {format.format(new Date(point.at))},{" "}
                    {CLICKS.format(point.clicks)}{" "}
                    {point.clicks === 1 ? "click" : "clicks"}
                  </div>
                );
              }}
            />
            {/*
             * No mount animation. It is worth little on a chart one person
             * opens, and it costs determinism: bars grow from zero height, so
             * a screenshot or an assertion that arrives early sees an empty
             * chart — and `fullPage` screenshots re-trigger it by scrolling,
             * which is exactly how this was found.
             */}
            {/*
             * `minPointSize` so a quiet bucket is a mark rather than nothing.
             * The caption promises quiet days are *shown* as zero, and a
             * zero-height bar occupies its slot on the axis while drawing no
             * ink at all — indistinguishable from a day the chart has no
             * answer for. `app.css` never lets a bar fall below 2px either.
             */}
            <Bar
              dataKey="clicks"
              fill="var(--color-print)"
              maxBarSize={18}
              minPointSize={2}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

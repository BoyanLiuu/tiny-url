import type { LinkRange, SeriesGranularity } from "@/lib/api/types";

/**
 * Which span of time a range means, and how many buckets it holds.
 * ARCHITECTURE §6, IMPLEMENTATION_PLAN step 9.
 *
 * SEPARATE FROM THE SQL, AND PURE, because this is where the off-by-one lives.
 * Step 9's objective is numbers that match a count written by hand, and the
 * thing that makes them not match is never the aggregate — it is the edge of
 * the window. A function taking `now` and returning a start and a count can be
 * tested at midnight, across a month boundary, and in a leap year without a
 * database.
 *
 * BUCKETS ARE CALENDAR-ALIGNED, NOT ROLLING, and this resolves a disagreement
 * inside §6 itself. Its series snippet reads `day >= current_date - 29` —
 * calendar days — and its referrers snippet reads `ts > now() - interval '30
 * days'`, a rolling window. Those are different windows: the rolling one
 * starts mid-day, so a day-bucketed series over it has 31 buckets of which the
 * first and last are partial.
 *
 * Calendar alignment is chosen because `Stats.buckets` is a contract with the
 * chart — §7 has the client zero-fill its gaps against exactly this number, so
 * "30d" must mean exactly 30 buckets or the client pads a series it was told
 * is shorter than it is. The cost is that the newest bucket is the day so far
 * rather than a whole day, which is what every analytics product shows anyway.
 */

/**
 * The longest window "all time" will draw, in days.
 *
 * ONE DEFINITION, IMPORTED BY THE MOCK rather than copied into it. The mock
 * had its own `ALL_TIME_DAYS = 45` from step 2 and this module was written
 * without one, so the real endpoint and the fixture the screens were built
 * against disagreed by up to several hundred buckets. Two copies of a number
 * the UI quotes in words is how that happens twice.
 *
 * 45 rather than 30 so "all time" is visibly longer than the 30-day range
 * beside it, and not so long that the bars stop being readable.
 */
export const ALL_TIME_MAX_DAYS = 45;

/** The four ranges §7 documents. */
const RANGES: ReadonlySet<string> = new Set([
  "24h",
  "7d",
  "30d",
  "all",
] satisfies LinkRange[]);

/**
 * A `range` query parameter, defaulting to the design's 30 days.
 *
 * AN UNKNOWN RANGE IS REFUSED RATHER THAN COERCED, which is the whole reason
 * this is a function and not a cast. Falling back to `30d` would answer 200
 * with numbers that do not describe what was asked — and step 9 exists because
 * a wrong range is the one error a chart renders convincingly.
 *
 * It lives here rather than in the route handler so it can be tested without a
 * session: the route's own 401 fires first, so over HTTP there is no way to
 * reach the branch at all.
 */
export const parseRange = (raw: string | null): LinkRange | null => {
  if (raw === null || raw === "") return "30d";
  return RANGES.has(raw) ? (raw as LinkRange) : null;
};

/** The design's 24-hour screen is by hour; every longer range is by day. */
export const granularityFor = (range: LinkRange): SeriesGranularity =>
  range === "24h" ? "hour" : "day";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The start of the UTC hour or day containing `at`.
 *
 * UTC EXPLICITLY, matching the `AT TIME ZONE 'UTC'` in the SQL. The session's
 * `TimeZone` is UTC on Supabase — measured — but a bucket boundary that
 * depends on a server setting is a number that changes meaning when someone
 * changes a config, and the symptom would be a chart off by one day.
 */
const truncate = (at: Date, granularity: SeriesGranularity): Date => {
  const ms = at.getTime();
  const size = granularity === "hour" ? HOUR_MS : DAY_MS;
  /*
   * Epoch milliseconds are UTC by definition and both sizes divide the epoch
   * evenly, so flooring is exact — no calendar arithmetic, and no dependence
   * on the host's local zone the way `setUTCHours` on a copied Date invites.
   */
  return new Date(Math.floor(ms / size) * size);
};

export type StatsWindow = {
  /** Inclusive lower bound, aligned to a bucket boundary. */
  start: Date;
  granularity: SeriesGranularity;
  /** How many buckets the range covers, including the partial newest one. */
  buckets: number;
};

/**
 * The window for a range.
 *
 * `all` IS AS LONG AS THE LINK HAS EXISTED, which is why this needs the
 * link's creation time: §7 says only the server can say how many buckets "all
 * time" covers, and a client guessing it would pad or truncate the chart.
 *
 * A link created in the future — clock skew, or a seeded fixture — yields one
 * bucket rather than a negative count. Nothing should produce that, and a
 * negative `buckets` would reach the chart as an invisible series.
 */
export const statsWindow = (
  range: LinkRange,
  now: Date,
  linkCreatedAt: Date,
): StatsWindow => {
  const granularity = granularityFor(range);

  if (range === "24h") {
    const current = truncate(now, "hour");
    return {
      start: new Date(current.getTime() - 23 * HOUR_MS),
      granularity,
      buckets: 24,
    };
  }

  if (range === "7d" || range === "30d") {
    const days = range === "7d" ? 7 : 30;
    const current = truncate(now, "day");
    return {
      start: new Date(current.getTime() - (days - 1) * DAY_MS),
      granularity,
      buckets: days,
    };
  }

  /*
   * `all`: from the day the link was created — BUT CAPPED, which the first
   * version of this dropped.
   *
   * The mock has capped it at `ALL_TIME_MAX_DAYS` since step 2 and the
   * detail page's own caption says so in words: "Every day since it was made,
   * UP TO 45". Without the cap a link a year old answers 365 buckets and the
   * chart draws 365 bars in the width of thirty, which is a solid block rather
   * than a reading. A two-year-old link answers 730.
   *
   * So "all" means every day since it was made, or the most recent
   * `ALL_TIME_MAX_DAYS` of them, whichever is shorter — the caption's "shows
   * the most recent stretch of it rather than all of it".
   */
  const createdDay = truncate(linkCreatedAt, "day");
  const current = truncate(now, "day");
  const earliestAllowed = new Date(
    current.getTime() - (ALL_TIME_MAX_DAYS - 1) * DAY_MS,
  );

  const start =
    createdDay.getTime() < earliestAllowed.getTime()
      ? earliestAllowed
      : createdDay;
  const spanned =
    Math.round((current.getTime() - start.getTime()) / DAY_MS) + 1;

  return { start, granularity, buckets: Math.max(1, spanned) };
};

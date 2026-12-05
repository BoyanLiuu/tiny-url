import type { PrismaClient } from "@/generated/prisma/client";
import type { Breakdown, LinkRange, SeriesPoint, Stats } from "@/lib/api/types";
import { getLink } from "@/lib/links/queries";
import { statsWindow } from "@/lib/stats/window";

/**
 * The analytics aggregates. ARCHITECTURE §6, IMPLEMENTATION_PLAN step 9.
 *
 * HAND-WRITTEN SQL THROUGH `$queryRaw`, WHICH IS THE POINT OF THE EXERCISE.
 * §6: Prisma Client covers the CRUD and the dashboard list; these stay raw
 * because being able to read them and run `EXPLAIN ANALYZE` against them is
 * the stated learning goal of the project. They are also the queries that
 * have to stay cheap at step 13's two million rows.
 *
 * THREE THINGS MEASURED BEFORE WRITING ANY OF IT, each of which changed the
 * SQL rather than confirming it:
 *
 *   1. `search_path` on this connection is `"$user", public, extensions` —
 *      `tiny_url` IS NOT IN IT. An unqualified `FROM clicks` fails outright,
 *      so every table below is written `tiny_url.clicks`. Prisma Client reads
 *      the schema from `@@schema` and never needed the path; raw SQL does.
 *   2. `count(*)` comes back as a JavaScript BIGINT, which `JSON.stringify`
 *      throws on — so a route returning it unconverted answers 500. Every
 *      count is cast in SQL with `::int` rather than converted afterwards: at
 *      step 13's volume a bucket count is far inside int4, and casting at the
 *      source means no caller can forget.
 *   3. The session `TimeZone` is `UTC`. The SQL still says `AT TIME ZONE
 *      'UTC'` explicitly, because a bucket boundary that depends on a server
 *      setting is a chart that moves by a day when someone changes a config.
 *
 * `link_id` IS COMPARED AS TEXT, WITH NO `::uuid` CAST, and the first version
 * of this had one on every query. The ids are uuid v7 VALUES held in `text`
 * COLUMNS: Prisma maps `String @default(uuid(7))` to `TEXT` unless the field
 * says `@db.Uuid`, and the migration confirms `"link_id" TEXT NOT NULL`. The
 * cast failed outright with `operator does not exist: text = uuid`, which is
 * the good outcome — the version worth avoiding is casting the COLUMN to uuid
 * instead, which parses, returns the right answer, and silently stops using
 * `clicks_link_id_ts_idx`.
 *
 * NO `generate_series`, SO THE SERIES IS SPARSE. §6 fills gaps client-side
 * against a generated range, and `Stats.buckets` is what it fills against.
 * A bucket with no clicks is therefore ABSENT here, not zero — which is also
 * what keeps the client's gap-filling exercised rather than incidentally
 * correct.
 *
 * NO UNION OVER `link_daily`, AND THERE NEVER WILL BE. §6 describes this as a
 * single `GROUP BY` over raw `clicks` "until the rollup lands at step 15" —
 * step 15 was cut on 2026-12-05 along with the synthetic-volume step that was
 * the only way to show the rollup helped, so this IS the final shape.
 *
 * It stays cheap to change if traffic ever justifies it: `clicks` keeps every
 * row, so `link_daily` can be built from source at any time. See
 * `decisions.md`.
 */

/**
 * Either the root client or a transaction's — the query helpers below take
 * whichever, because they run inside `$transaction`'s callback now and `tx`
 * is not a `PrismaClient`. Only `$queryRaw` is used, so this is all they need.
 */
type StatsClient = Pick<PrismaClient, "$queryRaw">;

/** How many rows a breakdown table shows. §6's `LIMIT 10`. */
const BREAKDOWN_LIMIT = 10;

/*
 * The shapes the raw queries return. Written out because `$queryRaw` is
 * typed by its caller — it cannot check these against the database, so a
 * wrong name here is a silent `undefined` rather than an error, and the db
 * test is what actually holds them honest.
 */
type TotalsRow = {
  total: number;
  uniques: number;
  last: Date | null;
};

type SeriesRow = { at: Date; clicks: number };
type BreakdownRow = { name: string; clicks: number };

/**
 * One link's statistics over one range.
 *
 * OWNERSHIP FIRST, AND THROUGH `getLink`, so stats answer 404 for a link that
 * is not yours exactly as every other read does — §7 makes analytics
 * owner-only, and an id in a path is a guess anyone can make. Reusing
 * `getLink` rather than repeating the filter also means the aggregates below
 * never run for a link the caller cannot see.
 *
 * ONE TRANSACTION, for the same reason the dashboard's chip counts share one:
 * a click landing between the totals query and the series query would make
 * `totalClicks` disagree with the sum of the series, and the page would render
 * two numbers that cannot both be right. A snapshot is cheaper than explaining
 * that.
 */
export const getStats = async (
  db: PrismaClient,
  clerkUserId: string,
  id: string,
  range: LinkRange = "30d",
  now = new Date(),
): Promise<Stats> => {
  const link = await getLink(db, clerkUserId, id);

  const { start, granularity, buckets } = statsWindow(
    range,
    now,
    new Date(link.createdAt),
  );

  /*
   * AN INTERACTIVE TRANSACTION AT REPEATABLE READ, and both halves of that
   * were measured rather than assumed.
   *
   * WHY REPEATABLE READ: Postgres defaults to READ COMMITTED, where every
   * STATEMENT takes its own snapshot. So a click committing between the totals
   * query and the series query is counted by one and not the other — inside a
   * transaction — and the page renders a total that does not match the sum of
   * its own bars. One `$transaction` is not one snapshot.
   *
   * WHY NOT THE ARRAY FORM: this was first written as
   * `$transaction([...], { isolationLevel: "RepeatableRead" })`, which READS
   * correctly and does nothing. Measured from inside it, `SHOW
   * transaction_isolation` still answered `read committed` — Prisma's batch
   * form takes the option and ignores it. The interactive form answers
   * `repeatable read`, so that is what this is.
   *
   * The cost is five round trips instead of one batched exchange, paid on a
   * page that is already several queries deep. Worth it: the total and the
   * chart beside it are the two numbers a reader compares, and "they can
   * disagree by a click" is not something a UI can explain.
   */
  const { totals, series, referrers, countries, devices } =
    await db.$transaction(
      async (tx) => ({
        totals: await totalsQuery(tx, id, start),
        series: await seriesQuery(tx, id, start, granularity),
        referrers: await breakdownQuery(tx, id, start, "referrer"),
        countries: await breakdownQuery(tx, id, start, "country"),
        devices: await breakdownQuery(tx, id, start, "device"),
      }),
      { isolationLevel: "RepeatableRead" },
    );

  const row = totals[0];
  const totalClicks = row?.total ?? 0;

  return {
    range,
    granularity,
    buckets,
    /*
     * THE WINDOW'S START, so the chart does not rebuild the axis from the
     * browser's clock. `fillGaps` defaults `now` to `Date.now()` and lays out
     * `buckets` back from it — but the server chose this window from the
     * server's clock, and the two are minutes apart on a laptop that has been
     * asleep. Crossing an hour or a UTC midnight between the response and the
     * render dropped the oldest bucket's clicks and appended an empty bar at
     * the other end, which is a chart that is quietly wrong rather than
     * visibly broken.
     */
    start: start.toISOString(),
    totalClicks,
    uniqueVisitors: row?.uniques ?? 0,
    lastClickAt: row?.last?.toISOString() ?? null,
    series: series.map(toSeriesPoint),
    referrers: withRemainder(referrers, totalClicks, "Other sources"),
    countries: withRemainder(countries, totalClicks, "Other countries"),
    devices: withRemainder(devices, totalClicks, "Other devices"),
  };
};

/**
 * Append the aggregate row for everything past `LIMIT 10`.
 *
 * WITHOUT THIS THE SHARES DO NOT SUM, which is what a review found. §6 caps
 * each breakdown at ten rows, `BreakdownTable` computes each row's percentage
 * against `totalClicks`, and the mock emitted an "Other sources" row from step
 * 2 — so the real endpoint dropped the tail and left the table showing shares
 * adding up to a third of the traffic with the rest silently missing.
 *
 * NO EXTRA QUERY IS NEEDED, because `coalesce` means every click lands in
 * exactly one group: a click with no referrer is `direct`, one with no country
 * is `Unknown`. So the groups partition the window and the remainder is
 * `totalClicks` minus what the top ten hold.
 *
 * It stays LAST however large it is — the design's placement, and the right
 * one: sorted with the rest it reads as a source of its own, and a bucket of
 * everything else is not a peer of the things it holds.
 */
const withRemainder = (
  rows: BreakdownRow[],
  totalClicks: number,
  label: string,
): Breakdown[] => {
  const shown = rows.map(toBreakdown);
  const counted = shown.reduce((sum, entry) => sum + entry.clicks, 0);
  const remainder = totalClicks - counted;

  if (remainder <= 0) return shown;
  return [...shown, { name: label, clicks: remainder }];
};

const toSeriesPoint = (row: SeriesRow): SeriesPoint => ({
  at: row.at.toISOString(),
  clicks: row.clicks,
});

const toBreakdown = (row: BreakdownRow): Breakdown => ({
  name: row.name,
  clicks: row.clicks,
});

/**
 * Totals, uniques and the most recent click, in one pass over the window.
 *
 * `count(DISTINCT ip_hash)` IGNORES NULLS, which is correct and surprising
 * enough to write down: a click recorded without a pepper has no hash, so it
 * counts towards `totalClicks` and not towards `uniqueVisitors`. On a
 * deployment with no `IP_HASH_PEPPER` that reads as real traffic with zero
 * visitors — which is the honest answer, and is why `config.ts` warns rather
 * than failing quietly.
 */
const totalsQuery = (db: StatsClient, linkId: string, start: Date) =>
  db.$queryRaw<TotalsRow[]>`
    SELECT count(*)::int                 AS total,
           count(DISTINCT ip_hash)::int  AS uniques,
           max(ts)                       AS last
    FROM tiny_url.clicks
    WHERE link_id = ${linkId}
      AND ts >= ${start}
  `;

/**
 * Clicks per bucket, sparse, oldest first.
 *
 * TWO LITERAL QUERIES RATHER THAN AN INTERPOLATED UNIT. `date_trunc`'s first
 * argument is a value and could be parameterised, but the granularity comes
 * from a two-member union and writing both out means no identifier is ever
 * assembled from anything — there is no `Prisma.raw` in this file, so there is
 * nothing for a future caller to pass a string into.
 *
 * The double `AT TIME ZONE 'UTC'` is not redundant: the first converts the
 * `timestamptz` to a naive UTC timestamp so the truncation happens on UTC
 * wall-clock fields, the second converts the truncated value back to an
 * instant so the driver hands back a `Date` rather than a zoneless string.
 */
const seriesQuery = (
  db: StatsClient,
  linkId: string,
  start: Date,
  granularity: "hour" | "day",
) =>
  granularity === "hour"
    ? db.$queryRaw<SeriesRow[]>`
        SELECT date_trunc('hour', ts AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS at,
               count(*)::int AS clicks
        FROM tiny_url.clicks
        WHERE link_id = ${linkId}
          AND ts >= ${start}
        GROUP BY 1
        ORDER BY 1
      `
    : db.$queryRaw<SeriesRow[]>`
        SELECT date_trunc('day', ts AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS at,
               count(*)::int AS clicks
        FROM tiny_url.clicks
        WHERE link_id = ${linkId}
          AND ts >= ${start}
        GROUP BY 1
        ORDER BY 1
      `;

/**
 * One breakdown table, biggest first.
 *
 * THE FALLBACK LABEL DIFFERS BY COLUMN, deliberately. §6 specifies
 * `coalesce(referrer_host, 'direct')` — a click with no referrer is not
 * missing data, it is a direct visit, and that is the single largest honest
 * bucket for a short link. A missing country or device IS missing data, so it
 * reads `Unknown` rather than being dressed up as a category someone chose.
 *
 * That distinction became load-bearing at step 8: this project has no bot
 * column, so a link previewer is exactly a click whose device and OS are
 * null. `Unknown` is where that traffic shows up, and labelling it `desktop`
 * is the defect step 8's review found.
 *
 * `ORDER BY clicks DESC, name` — the name breaks the tie, because `LIMIT 10`
 * over an unstable order gives a different tenth row on each refetch for no
 * reason the reader can see.
 */
const breakdownQuery = (
  db: StatsClient,
  linkId: string,
  start: Date,
  column: "referrer" | "country" | "device",
) => {
  if (column === "referrer") {
    return db.$queryRaw<BreakdownRow[]>`
      SELECT coalesce(referrer_host, 'direct') AS name,
             count(*)::int                     AS clicks
      FROM tiny_url.clicks
      WHERE link_id = ${linkId}
        AND ts >= ${start}
      GROUP BY 1
      ORDER BY clicks DESC, name
      LIMIT ${BREAKDOWN_LIMIT}
    `;
  }

  if (column === "country") {
    return db.$queryRaw<BreakdownRow[]>`
      SELECT coalesce(country, 'Unknown') AS name,
             count(*)::int                AS clicks
      FROM tiny_url.clicks
      WHERE link_id = ${linkId}
        AND ts >= ${start}
      GROUP BY 1
      ORDER BY clicks DESC, name
      LIMIT ${BREAKDOWN_LIMIT}
    `;
  }

  return db.$queryRaw<BreakdownRow[]>`
    SELECT coalesce(device_type, 'Unknown') AS name,
           count(*)::int                    AS clicks
    FROM tiny_url.clicks
    WHERE link_id = ${linkId}
      AND ts >= ${start}
    GROUP BY 1
    ORDER BY clicks DESC, name
    LIMIT ${BREAKDOWN_LIMIT}
  `;
};

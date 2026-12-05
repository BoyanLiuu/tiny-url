/**
 * The API contract, taken from ARCHITECTURE §3 (data model) and §7 (routes).
 *
 * The prototype's `hallmark/data.js` describes a different model — its `Link`
 * carries `title` and `maxClicks`, both of which this design cut. These types
 * are the authority; that file is only a layout reference.
 */

export type LinkRange = "24h" | "7d" | "30d" | "all";

/** One row of `links`, plus the click total the dashboard list shows. */
/** ARCHITECTURE §3: chosen for the width of a table cell, not the column type. */
export const TITLE_MAX_LENGTH = 30;

/** The derived states a link can be filtered by. */
export type LinkStatusFilter = "all" | "live" | "ended";

export type Link = {
  id: string;
  slug: string;
  destinationUrl: string;
  /** Null when never given one, which the list renders as an em dash. */
  title: string | null;
  /** Null for anonymous links, which never acquire an owner. */
  clerkUserId: string | null;
  /** The owner's reversible off switch. Not a deletion marker. */
  isActive: boolean;
  /** Null means no end date, which only an owned link can have. */
  expiresAt: string | null;
  createdAt: string;
  /** Derived from `clicks`; no column stores it. */
  totalClicks: number;
};

export type CreateLinkInput = {
  url: string;
  slug?: string;
  title?: string | null;
  expiresAt?: string | null;
};

export type CreateLinkResult = {
  slug: string;
  shortUrl: string;
  /**
   * The QR code, as SVG markup rendered on the server.
   *
   * In the response rather than behind a route of its own: §7's API surface
   * has no endpoint for it, and the picture cannot change once the link
   * exists, so fetching it separately would be a second round trip for a
   * constant. Optional because the mock does not produce one.
   */
  qrSvg?: string;
};

export type UpdateLinkInput = {
  destinationUrl?: string;
  /** Pass null to clear it; omit to leave it alone. */
  title?: string | null;
  isActive?: boolean;
  expiresAt?: string | null;
};

export type LinkQuery = {
  page?: number;
  pageSize?: number;
  /** Matches title, slug and destination. */
  q?: string;
  status?: LinkStatusFilter;
};

export type LinkPage = {
  links: Link[];
  page: number;
  pageSize: number;
  /** Rows matching the current query, which is what pagination counts. */
  totalLinks: number;
  /**
   * Counts for the filter chips. They cover every link the search matches,
   * not the page on screen, which is why the server answers them.
   */
  counts: Record<LinkStatusFilter, number>;
};

/** One breakdown table: referrers, countries or devices, as §7 lists. */
export type Breakdown = {
  name: string;
  clicks: number;
};

/**
 * How the series is bucketed, which follows the range: the design's 24-hour
 * screen is "by hour", every longer one is by day. The chart needs to know
 * which, because an hour label and a date label are not interchangeable.
 */
export type SeriesGranularity = "hour" | "day";

export type SeriesPoint = {
  /** ISO instant at the start of the bucket. */
  at: string;
  clicks: number;
};

export type Stats = {
  range: LinkRange;
  granularity: SeriesGranularity;
  /**
   * ISO instant of the first bucket, so the chart lays its axis out against
   * the window the SERVER chose.
   *
   * Without it `fillGaps` rebuilt the axis from `Date.now()` in the browser,
   * and the two clocks are not the same one — crossing an hour or a UTC
   * midnight between the response and the render dropped the oldest bucket's
   * clicks and appended an empty bar. A chart that is quietly wrong is worse
   * than one that fails to draw.
   */
  start: string;
  /**
   * How many buckets the range covers, which only the server can say: "all
   * time" is as long as the link has existed. The chart fills its gaps against
   * this, so a client that guessed it would pad or truncate whenever the two
   * disagreed.
   */
  buckets: number;
  totalClicks: number;
  /**
   * Distinct visitors across the whole range, not per day. The pepper is
   * constant precisely so this is a true unique over any range — see the
   * decision log. The design's caption says "counted once per visitor per
   * day", which describes the rotating-salt design that was rejected.
   */
  uniqueVisitors: number;
  /** Null when the range holds no clicks. */
  lastClickAt: string | null;
  /**
   * Sparse on purpose: §6 fills gaps client-side against a generated range, so
   * a bucket with no clicks is absent rather than zero. A dense series here
   * would leave that gap-filling untested until the real API arrived.
   */
  series: SeriesPoint[];
  /**
   * Three breakdowns, as §7 lists and the design draws. `clicks.os` and
   * `clicks.browser` are stored but not shown; the plan's capability list
   * promises tables for them and is the outlier.
   */
  referrers: Breakdown[];
  countries: Breakdown[];
  devices: Breakdown[];
};

/**
 * Why a call failed, in the terms the screens report to the user.
 *
 * `status` is the HTTP status the real route will answer with, so a screen's
 * handling is written once against the code it will actually receive.
 */
export type ApiErrorCode =
  | "invalid-url"
  | "invalid-alias"
  | "title-too-long"
  | "invalid-expiry"
  | "private-address"
  | "self-reference"
  | "alias-taken"
  | "alias-reserved"
  | "unsafe-destination"
  | "rate-limited"
  /**
   * No session where one is required. 401, and distinct from `not-found` on
   * purpose: §7 makes "no such link" and "not your link" the same answer so an
   * id cannot be confirmed by probing, but "you are not signed in" is about
   * the caller rather than the resource — the dashboard's answer to it is to
   * send you to sign in, which it cannot do if it reads as a missing link.
   */
  | "unauthenticated"
  /**
   * A write that did not come from this site. 403, and deliberately not the
   * 503 it first answered: 503 tells the caller to try again later, which is
   * exactly the wrong advice for a forged request and exactly the right advice
   * for the honest one that never existed.
   */
  | "cross-origin"
  | "not-found"
  | "unavailable";

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  "invalid-url": 400,
  "invalid-alias": 400,
  "title-too-long": 400,
  "invalid-expiry": 400,
  "private-address": 400,
  "self-reference": 400,
  "alias-taken": 409,
  "alias-reserved": 409,
  "unsafe-destination": 422,
  "rate-limited": 429,
  unauthenticated: 401,
  "cross-origin": 403,
  "not-found": 404,
  unavailable: 503,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  /**
   * `options` carries `cause`, so an error raised in place of a lower-level
   * one does not throw the reason away: a 503 from a counter that could not be
   * reached keeps the fetch failure underneath it for the logs, while the
   * caller sees a code and a sentence it can show someone.
   */
  constructor(code: ApiErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
  }
}

export const isApiError = (error: unknown): error is ApiError =>
  error instanceof ApiError;

/** Which field a failure belongs under on a form. */
export type LinkField = "url" | "title" | "slug" | "expiresAt";

export type FieldIssue = {
  field: LinkField;
  code: ApiErrorCode;
  message: string;
};

/**
 * One or more field failures from a single request.
 *
 * The design's create screen shows every field's error at once — a bad address
 * and a reserved alias together — so validation collects rather than stopping
 * at the first. The real boundary is Zod, which reports all of its issues, so
 * this is the shape the swap arrives at rather than a detour.
 *
 * It extends `ApiError` and reports the **first** issue as its own `code` and
 * `message`, so a caller that only knows how to show one failure still shows a
 * true one. Callers that can show all of them read `issues`.
 */
export class ValidationError extends ApiError {
  readonly issues: readonly FieldIssue[];

  constructor(issues: readonly FieldIssue[]) {
    if (issues.length === 0) {
      throw new Error("ValidationError needs at least one issue");
    }
    super(issues[0].code, issues[0].message);
    this.name = "ValidationError";
    this.issues = issues;
  }
}

export const isValidationError = (error: unknown): error is ValidationError =>
  error instanceof ValidationError;

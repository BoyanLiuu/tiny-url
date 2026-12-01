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

/** One breakdown table: referrers, countries, devices, operating systems, browsers. */
export type Breakdown = {
  name: string;
  clicks: number;
};

export type Stats = {
  range: LinkRange;
  totalClicks: number;
  uniqueVisitors: number;
  /**
   * Sparse on purpose: §6 fills gaps client-side against a generated date
   * range, so a day with no clicks is absent rather than zero. A dense series
   * here would leave that gap-filling untested until the real API arrived.
   */
  series: { day: string; clicks: number }[];
  referrers: Breakdown[];
  countries: Breakdown[];
  devices: Breakdown[];
  operatingSystems: Breakdown[];
  browsers: Breakdown[];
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
  "not-found": 404,
  unavailable: 503,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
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

/**
 * The API contract, taken from ARCHITECTURE §3 (data model) and §7 (routes).
 *
 * The prototype's `hallmark/data.js` describes a different model — its `Link`
 * carries `title` and `maxClicks`, both of which this design cut. These types
 * are the authority; that file is only a layout reference.
 */

export type LinkRange = "24h" | "7d" | "30d" | "all";

/** One row of `links`, plus the click total the dashboard list shows. */
export type Link = {
  id: string;
  slug: string;
  destinationUrl: string;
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
  expiresAt?: string | null;
};

export type CreateLinkResult = {
  slug: string;
  shortUrl: string;
};

export type UpdateLinkInput = {
  destinationUrl?: string;
  isActive?: boolean;
  expiresAt?: string | null;
};

export type LinkPage = {
  links: Link[];
  page: number;
  pageSize: number;
  totalLinks: number;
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

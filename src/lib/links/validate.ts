/**
 * Destination and alias rules, shared by the mock now and the create route at
 * step 6. ARCHITECTURE §7: a destination must parse as http(s), must not
 * resolve to a private address, and must not point back at this host.
 *
 * The private-address check here is lexical only. It rejects the literals and
 * ranges an attacker types directly; it cannot see where a hostname resolves.
 * The server-side check at step 6 is what closes that, and until then this is
 * a UX guard rather than an SSRF defence.
 */

import {
  ApiError,
  type CreateLinkInput,
  type FieldIssue,
  isApiError,
  type Link,
  type LinkField,
  TITLE_MAX_LENGTH,
  type UpdateLinkInput,
} from "@/lib/api/types";

/** Reserved first path segments. A link here would shadow a real route. */
export const RESERVED_SLUGS = new Set([
  "api",
  "dashboard",
  "login",
  "sign-in",
  "sign-up",
  "_next",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  /*
   * EVERY ROOT-LEVEL ROUTE THIS APP SERVES BELONGS HERE, and the reason is
   * worse than a conflict: Next matches a static segment before `[slug]`, so
   * an alias with one of these names is accepted at creation and then
   * permanently shadowed — the owner holds a link that can never resolve, and
   * nothing anywhere reports it.
   *
   * `ended` and `design` were already missing when step 5 added `missing` and
   * `preview`; `reserved-routes.test.ts` now derives the list from the route
   * tree so the next page added cannot forget.
   */
  "ended",
  "missing",
  "preview",
  "design",
]);

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /\.local$/i,
  /\.internal$/i,
];

/** ARCHITECTURE §4 specifies this exactly: `^[a-zA-Z0-9_-]{3,32}$`. */
const SLUG_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

export const assertValidDestination = (raw: string, ownHost: string): URL => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiError(
      "invalid-url",
      "That isn’t a full address. Start it with https://",
    );
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError("invalid-url", "Only http and https links work here.");
  }

  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(url.hostname))) {
    throw new ApiError(
      "private-address",
      "Private and local addresses can’t be shortened.",
    );
  }

  if (url.host.toLowerCase() === ownHost.toLowerCase()) {
    throw new ApiError(
      "self-reference",
      "That points back at this site, which would loop forever.",
    );
  }

  return url;
};

/**
 * Returns the title to store, or null when there is nothing to store.
 *
 * Trimming before measuring matters: a title of 30 spaces is not a title, and
 * one that only exceeds the cap because of trailing whitespace should be
 * accepted rather than refused on a character the user cannot see.
 */
export const normaliseTitle = (title: string | null | undefined) => {
  if (title === null || title === undefined) return null;

  const trimmed = title.trim();
  if (trimmed === "") return null;

  if (trimmed.length > TITLE_MAX_LENGTH) {
    throw new ApiError(
      "title-too-long",
      `A title can be up to ${TITLE_MAX_LENGTH} characters.`,
    );
  }

  return trimmed;
};

/** What `<input type="date">` submits: a calendar date with no time in it. */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A timestamp, which is the other shape `expires_at` is ever written as.
 *
 * Wide enough for what a database actually returns — Postgres serialises
 * microseconds, and an offset is written `+0000` or `+00:00` — and narrow
 * enough to mean something: the hour, minute and second are bounded, because
 * `T24:00:00Z` parses as the next day and `\d{2}` would wave it through.
 *
 * The offset has to carry its minutes, because a bare `+00` is valid ISO 8601
 * and *not* something `Date` can read — and a shape this accepts that the
 * parser then rejects is a rule claiming more than it keeps.
 */
const ISO_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?(Z|[+-]([01]\d|2[0-3]):?[0-5]\d)$/;

/**
 * The instant a timestamp names, or null.
 *
 * Shaped first, then parsed, because `new Date` is lax to the point of being
 * no check at all: `new Date("31 Dec 2026 junk")` is 1 July 2026, a date
 * nobody wrote — and, stored, an expiry nobody chose.
 *
 * Shape is not enough on its own either. `2026-02-31T12:00:00Z` is correctly
 * shaped and silently becomes 3 March, so the calendar date is read back the
 * same way `endOfLocalDay` reads its own: a day that does not exist is not a
 * day, whatever time is attached to it.
 */
const instantOrNull = (raw: string) => {
  const parts = ISO_INSTANT.exec(raw);
  if (parts === null) return null;

  const [year, month, day] = [
    Number(parts[1]),
    Number(parts[2]),
    Number(parts[3]),
  ];
  const asDay = new Date(Date.UTC(year, month - 1, day));
  if (
    asDay.getUTCFullYear() !== year ||
    asDay.getUTCMonth() !== month - 1 ||
    asDay.getUTCDate() !== day
  ) {
    return null;
  }

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Returns the expiry to store, or null for "never stops".
 *
 * **A date with no time is a day in the viewer's calendar, not an instant.**
 * `new Date("2026-12-25")` is midnight *UTC*, which is the 24th in the
 * Americas, and two bugs came out of that single assumption: picking tomorrow
 * was refused as past west of UTC, and the day that was stored read back a day
 * earlier in the list than the one typed into the form. So the parts are
 * parsed into a local date, and the day ends when it ends where the user is.
 *
 * Today is allowed, and means tonight. A date already gone is refused rather
 * than treated as "end it now": `is_active` is the switch for that, and a link
 * arriving already expired is far more likely a typo in the year.
 *
 * A full timestamp passes through as the instant it already is — `expires_at`
 * is a timestamp in §3, so a value read back out of the database and sent
 * again must not be reinterpreted as a calendar day.
 *
 * **"Locally" is the process's zone, which is why the browser converts before
 * sending.** At step 6 this same function runs in a Vercel function at UTC,
 * where "the day the user meant" is not knowable from the date alone: an LA
 * evening is already tomorrow there. `instantFromDateInput` below is what the
 * form calls, so the wire carries an instant and the server never has to
 * guess. The date-only branch here stays for a hand-written API call, where
 * resolving in the server's zone is a stated approximation rather than a
 * silent one.
 *
 * `allowPast` exists for one case, and `collectUpdateIssues` explains it: an
 * expiry already gone, re-sent for the same day it already names.
 */
export const normaliseExpiry = (
  expiresAt: string | null | undefined,
  now = new Date(),
  { allowPast = false }: { allowPast?: boolean } = {},
) => {
  if (
    expiresAt === null ||
    expiresAt === undefined ||
    expiresAt.trim() === ""
  ) {
    return null;
  }

  const raw = expiresAt.trim();
  const parts = DATE_ONLY.exec(raw);
  const date = parts === null ? instantOrNull(raw) : endOfLocalDay(parts);

  if (date === null || Number.isNaN(date.getTime())) {
    throw new ApiError("invalid-expiry", "That is not a date.");
  }

  if (!allowPast && date.getTime() <= now.getTime()) {
    throw new ApiError(
      "invalid-expiry",
      "Pick today or a later date, or leave it empty.",
    );
  }

  return date.toISOString();
};

/**
 * What the create and edit forms send for a date field: the instant that day
 * ends where the person picking it is standing.
 *
 * Converted in the browser on purpose. The server cannot do it — it runs at
 * UTC and a calendar date alone does not say whose calendar — and the wire
 * format is a timestamp either way, per §3.
 *
 * A value the picker could not have produced is passed through untouched, so
 * validation reports it rather than this quietly turning 31 February into
 * 3 March on the way out.
 */
export const instantFromDateInput = (value: string) => {
  const parts = DATE_ONLY.exec(value.trim());
  if (parts === null) return value;

  try {
    return endOfLocalDay(parts).toISOString();
  } catch {
    return value;
  }
};

/**
 * The other direction: the day a stored instant falls on, in the form a date
 * input wants, or "" for no expiry.
 *
 * Local, because that is what `instantFromDateInput` wrote — an expiry is the
 * last moment of a day in the owner's own zone, so reading it back any other
 * way shows them a different day than the one they picked. `toISOString`
 * here would be exactly that bug in reverse.
 */
export const dateInputFromInstant = (expiresAt: string | null) => {
  if (expiresAt === null) return "";

  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "";

  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * The instant an expiry names, or null when the value cannot be read as one.
 *
 * For reading an expiry back rather than setting one, so unlike
 * `normaliseExpiry` it does not judge whether the moment has passed — the
 * 410 page's date always has. It takes `unknown` because its callers are
 * query strings and other untrusted input, and it answers null rather than
 * throwing because there is nothing to report to: the page shows the sentence
 * without a date.
 *
 * A calendar day that does not exist answers null too. `new Date("2026-02-31")`
 * is quietly 2 March, which is how a date this module refuses to convert still
 * reached a reader — as a day nobody picked.
 */
export const instantFromExpiry = (value: unknown): string | null => {
  if (typeof value !== "string") return null;

  const raw = value.trim();
  if (raw === "") return null;

  if (DATE_ONLY.test(raw)) {
    const instant = instantFromDateInput(raw);
    // Unchanged means the conversion refused it — see `endOfLocalDay`.
    return instant === raw ? null : instant;
  }

  return instantOrNull(raw)?.toISOString() ?? null;
};

/**
 * The expiry to show, in the shape it should be shown in — or null when the
 * value cannot be read as one.
 *
 * Keeps the two shapes apart rather than flattening both to an instant,
 * because they are printed differently: a calendar day needs no timezone and
 * an instant needs the reader's, and this runs on a server that is neither.
 * See `EndedOn`.
 *
 * It returns the value rather than vouching for the caller's copy. A
 * predicate here meant the trimmed string was judged and the untrimmed one
 * passed on, so ` 2026-10-31` — whitespace `trim` removes and `Date` refuses
 * — was approved and then thrown on.
 */
export const showableExpiry = (value: unknown): string | null => {
  if (typeof value !== "string") return null;

  const raw = value.trim();
  if (DATE_ONLY.test(raw)) {
    return instantFromDateInput(raw) === raw ? null : raw;
  }

  return instantOrNull(raw)?.toISOString() ?? null;
};

/**
 * The last millisecond of the given calendar day, locally. Also rejects a day
 * that does not exist: `new Date(2026, 1, 31)` is silently 3 March, so the
 * parts are read back to prove the date survived.
 */
const endOfLocalDay = (parts: RegExpExecArray) => {
  const [year, month, day] = [
    Number(parts[1]),
    Number(parts[2]),
    Number(parts[3]),
  ];
  const date = new Date(year, month - 1, day, 23, 59, 59, 999);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new ApiError("invalid-expiry", "That is not a date.");
  }

  return date;
};

/** Whether an expiry has already passed. Null never stops, so it has not. */
const hasExpired = (expiresAt: string | null, now = new Date()) =>
  expiresAt !== null && new Date(expiresAt).getTime() <= now.getTime();

/**
 * Whether two expiries name the same day, locally — used to tell an expiry
 * that was edited from one that a form merely sent back unchanged.
 */
export const sameExpiryDay = (
  a: string | null | undefined,
  b: string | null | undefined,
) => {
  if (a === null || a === undefined || b === null || b === undefined) {
    return false;
  }

  const parse = (value: string) => {
    const parts = DATE_ONLY.exec(value.trim());
    return parts === null
      ? new Date(value.trim())
      : new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  };

  const left = parse(a);
  const right = parse(b);
  if (Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) {
    return false;
  }

  return left.toDateString() === right.toDateString();
};

/**
 * Whether a value is shaped like a slug — §4's `^[a-zA-Z0-9_-]{3,32}$`.
 *
 * For displaying one that came from outside, where the question is only
 * whether it could be a short code at all. Says nothing about reserved words
 * or whether a link exists; `assertValidAlias` is the rule for claiming one.
 */
export const isSlugShaped = (value: unknown): value is string =>
  typeof value === "string" && SLUG_PATTERN.test(value);

export const assertValidAlias = (alias: string) => {
  if (!SLUG_PATTERN.test(alias)) {
    throw new ApiError(
      "invalid-alias",
      "Use 3 to 32 letters, numbers, hyphens or underscores.",
    );
  }

  if (RESERVED_SLUGS.has(alias.toLowerCase())) {
    throw new ApiError(
      "alias-reserved",
      `“${alias}” is reserved. Pick another alias.`,
    );
  }
};

/**
 * Turns the throwing assertions above into collected issues: each `check`
 * runs one of them and records what it said instead of stopping the pass.
 */
const collector = () => {
  const issues: FieldIssue[] = [];

  const check = <T>(field: LinkField, run: () => T): T | undefined => {
    try {
      return run();
    } catch (error) {
      if (!isApiError(error)) throw error;
      issues.push({ field, code: error.code, message: error.message });
      return undefined;
    }
  };

  return { issues, check };
};

/**
 * Runs every field rule for a new link and reports all of them, instead of
 * stopping at the first.
 *
 * It returns the issues rather than raising them, so a caller can add the
 * checks only it can make — whether an alias is already taken, what Safe
 * Browsing says about the destination — and raise one `ValidationError`
 * carrying the lot. Raising here would mean a reserved alias hid a taken one.
 */
export const collectCreateIssues = (
  input: CreateLinkInput,
  ownHost: string,
  /**
   * The clock the past-expiry rule is measured against. Optional so the mock
   * and every existing caller keep working, and passed by `service.ts` so one
   * create resolves every date against ONE instant: it was threading `now`
   * into the 30-day ceiling and leaving this on the real clock, which is two
   * clocks in one validation pass and a test that expires on a fixed date.
   */
  now = new Date(),
) => {
  const { issues, check } = collector();

  const url = check("url", () => assertValidDestination(input.url, ownHost));
  const title = check("title", () => normaliseTitle(input.title));
  const expiresAt = check("expiresAt", () =>
    normaliseExpiry(input.expiresAt, now),
  );

  const alias = input.slug?.trim() ?? "";
  if (alias !== "") check("slug", () => assertValidAlias(alias));

  return { issues, values: { url, title, alias, expiresAt } };
};

/**
 * The same, for a change to an existing link. Every field is optional here —
 * an absent key means "leave it alone", which is not the same as clearing it —
 * so each value comes back as `undefined` when it was not sent.
 *
 * **An expiry that already passed is only refused when it names a new day.**
 * An edit form is filled from the link it is editing, so an expired link sends
 * its own expiry straight back; judging that again would make a link
 * unsaveable precisely once it had expired, complaining about a field the user
 * never touched.
 *
 * The same day is still re-normalised rather than kept as it was, because
 * nothing in the payload distinguishes a field sent back untouched from one
 * deliberately set to the day it already names — and for a link stored with a
 * mid-afternoon expiry, the second of those means "run to the end of that
 * day", which keeping the old instant would have silently dropped.
 *
 * The alias is absent because §7's `PATCH` cannot change it: the short address
 * is the one thing a link cannot take back.
 */
export const collectUpdateIssues = (
  input: UpdateLinkInput,
  current: Link,
  ownHost: string,
) => {
  const { issues, check } = collector();

  // Held in a local so the narrowing survives into the closure. `?? ""` there
  // read as a nullable field, which `destinationUrl` is not.
  const destination = input.destinationUrl;
  const url =
    destination === undefined
      ? undefined
      : check("url", () => assertValidDestination(destination, ownHost));

  const title =
    input.title === undefined
      ? undefined
      : check("title", () => normaliseTitle(input.title));

  const expiresAt =
    input.expiresAt === undefined
      ? undefined
      : check("expiresAt", () =>
          normaliseExpiry(input.expiresAt, new Date(), {
            // Forgiven only where the stored expiry is itself already gone —
            // the case this exists for. Keyed on the day alone it also
            // forgave a *moment* earlier today on a link expiring tonight,
            // which stored an expiry in the past and killed the link now.
            allowPast:
              hasExpired(current.expiresAt) &&
              sameExpiryDay(input.expiresAt, current.expiresAt),
          }),
        );

  return { issues, values: { url, title, expiresAt } };
};

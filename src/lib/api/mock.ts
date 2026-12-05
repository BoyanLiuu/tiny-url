/**
 * The mock behind `lib/api/links.ts`, for step 2 only. Every later step
 * deletes one function from here; the step is not done while its mock
 * survives.
 *
 * Three rules from IMPLEMENTATION_PLAN step 2, and each exists to stop the
 * screens being built against a fiction:
 *
 *   1. State is held in memory for the session, so "create a link and see it
 *      in the list" actually works. A reload resets it.
 *   2. Shapes come from ARCHITECTURE §7 and §3, never from the prototype.
 *   3. Calls take time and can be made to fail, because a mock that answers
 *      instantly and never fails is how loading and error states get written
 *      blind.
 */

import {
  ApiError,
  ValidationError,
  type CreateLinkInput,
  type CreateLinkResult,
  type FieldIssue,
  type Link,
  type LinkPage,
  type LinkQuery,
  type LinkRange,
  type LinkStatusFilter,
  type SeriesPoint,
  type Breakdown,
  type Stats,
  type UpdateLinkInput,
} from "@/lib/api/types";
import { collectCreateIssues, collectUpdateIssues } from "@/lib/links/validate";
import { linkStatus } from "@/lib/links/status";
import { ALL_TIME_MAX_DAYS } from "@/lib/stats/window";

/**
 * The fixture's own host, used only INSIDE this file and its test — for the
 * self-reference check and the short URL the mock hands back.
 *
 * NO APP CODE IMPORTS THIS ANY MORE. Nine components used to, and rendered it
 * as the live host wherever they ran, so on localhost and on every preview
 * deployment the page displayed and copied an address that was not the one
 * serving it. `lib/links/short-host.ts` is what they read now; this stays
 * because a fixture still needs a host to be consistent about.
 */
export const MOCK_HOST = "tiny-url.vercel.app";

/** The signed-in owner every seeded link belongs to. Step 7 replaces this with Clerk. */
export const MOCK_OWNER_ID = "user_mock_owner";

/*
 * `MOCK_OWNER_NAME` and `MOCK_OWNER_DISPLAY_NAME` are gone. The header read
 * them until step 7; it now takes the account as a prop from the dashboard
 * layout, which reads Clerk's session. `MOCK_OWNER_ID` above stays because
 * the seeded links still belong to it — the LIST is real, so a seeded link
 * only appears for a viewer whose Clerk id happens to be `user_mock_owner`,
 * which is nobody. The fixtures remain for the mock's own tests.
 */

const ANONYMOUS_EXPIRY_DAYS = 30;
const RATE_LIMIT_PER_MINUTE = 5;

/** What the screens can force, so each designed state is reachable on demand. */
export type MockFailure =
  | "none"
  | "list"
  | "stats"
  | "create"
  | "rate-limit"
  /*
   * `session` IS NOT A KIND OF `list`, which is the distinction step 7 added.
   * An expired session answers 401, and the list's error state offers `Try
   * again` — a button that resends the identical request and is refused
   * identically. The screen needs a different answer, so the mock needs a way
   * to produce the different failure.
   */
  | "session";

type MockSettings = {
  latencyMs: number;
  failure: MockFailure;
  signedIn: boolean;
};

const settings: MockSettings = {
  latencyMs: 400,
  failure: "none",
  /*
   * FALSE SINCE STEP 6, and it is the create path that made it a lie.
   *
   * `POST /api/links` is real now and Clerk is not wired until step 7, so
   * every link created today is anonymous: no owner, and §3's 30-day ceiling.
   * Left at `true`, the homepage offered a Title field that would land on an
   * ownerless link no dashboard can show, and hid the "30 days at most"
   * warning on an expiry the server would refuse.
   *
   * The cost is that the signed-in homepage goes unexercised for one step.
   * Step 7 replaces this whole object with a real session, at which point the
   * dashboard reads real rows too.
   */
  signedIn: false,
};

export const configureMock = (next: Partial<MockSettings>) => {
  Object.assign(settings, next);
};

export const mockSettings = (): Readonly<MockSettings> => ({ ...settings });

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const pause = async () => {
  if (settings.latencyMs > 0) await sleep(settings.latencyMs);
};

const unavailable = () =>
  new ApiError("unavailable", "Could not reach the server. Try again.");

let store: Link[] = [];
let nextId = 0;

const iso = (daysFromNow: number) =>
  new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString();

const seed = (): Link[] => [
  {
    id: "lnk_1",
    slug: "Xk3pQ9a",
    title: "EXPLAIN ANALYZE notes",
    // 791 characters, a real Google search URL with its session parameters
    // stripped. Length is the point: a 31-character destination never
    // reveals a truncation bug in the list, the detail page or the edit field.
    destinationUrl:
      "https://www.google.com/search?q=what+is+url+shortener&oq=what+is+url+shortener&gs_lp=Egdnd3Mtd2l6IhV3aGF0IGlzIHVybCBzaG9ydGVuZXIyBRAAGIAEMggQABiABBi0BzIFEAAYgAQyBRAAGIAEMgYQABgWGB4yBhAAGBYYHjIGEAAYFhgeMgYQABgWGB4yBhAAGBYYHjIGEAAYFhgeSNVLUDpYkkpwDngAkAEAmAF4oAGtCqoBBDI1LjG4AQPIAQD4AQGYAiigAqwLqAIKwgINECMYgAQYigUY6gIYJ8ICBxAjGOoCGCfCAgQQIxgnwgIKEAAYgAQYigUYQ8ICEBAAGIAEGIoFGEMYsQMYgwHCAgsQLhiABBixAxiDAcICERAuGIAEGLEDGIMBGMcBGNEDwgINEAAYgAQYigUYQxi0B8ICDRAjGKIHGJ4GGPAFGCfCAg0QABiABBiKBRhDGLEDwgIQEC4YgAQYigUYQxjHARjRA8ICERAAGIAEGIoFGLEDGIMBGLQHwgIUEC4YgAQYigUYsQMYgwEYxwEY0QPCAgsQABiABBixAxiDAcICCxAAGIAEGIoFGJECwgINECMY8AUYngYYogcYJ8ICFBAAGIAEGIoFGI0GGLEDGIMBGLQHwgIIEAAYgAQYsQPCAhEQABiABBiKBRiRAhixAxiDAZgDA_EFD8xpTZGvHTySBwQzOS4xoAfD4gGyBwQyNS4xuAeGC8IHBjEuMzEuOMgHUIAIAQ&sclient=gws-wiz",
    clerkUserId: MOCK_OWNER_ID,
    isActive: true,
    expiresAt: null,
    createdAt: iso(-34),
    totalClicks: 1284,
  },
  {
    id: "lnk_2",
    slug: "launch",
    title: "Launch post",
    destinationUrl: "https://example.com/blog/launching-the-thing",
    clerkUserId: MOCK_OWNER_ID,
    isActive: true,
    expiresAt: iso(4),
    createdAt: iso(-12),
    totalClicks: 317,
  },
  {
    id: "lnk_3",
    slug: "b2Wm7Lq",
    title: "Getting started guide",
    destinationUrl: "https://example.com/docs/getting-started",
    clerkUserId: MOCK_OWNER_ID,
    isActive: false,
    expiresAt: null,
    createdAt: iso(-8),
    totalClicks: 42,
  },
  {
    id: "lnk_4",
    slug: "zR8vT2c",
    title: null,
    destinationUrl: "https://example.com/promo/spring",
    clerkUserId: MOCK_OWNER_ID,
    isActive: true,
    expiresAt: iso(-2),
    createdAt: iso(-40),
    totalClicks: 903,
  },
  {
    id: "lnk_5",
    slug: "n4Jd6Kp",
    title: "Talk: indexes and you",
    destinationUrl: "https://example.com/talks/indexes-and-you",
    clerkUserId: MOCK_OWNER_ID,
    isActive: true,
    expiresAt: null,
    createdAt: iso(-3),
    totalClicks: 0,
  },
];

/**
 * Back to the defaults.
 *
 * THE VALUES HERE ARE THE DEFAULTS, not the object literal above — this runs
 * at module load, so anything it sets wins. Changing `signedIn` to `false` in
 * the literal and not here did precisely nothing: the homepage went on
 * offering a Title field that lands on an ownerless link no dashboard shows,
 * and went on hiding the "30 days at most" warning on an expiry the server
 * refuses. Two places, one of them inert, and the comment explaining the
 * change sat on the inert one.
 */
export const resetMock = () => {
  store = seed();
  nextId = store.length;
  settings.latencyMs = 400;
  settings.failure = "none";
  settings.signedIn = false;
};

resetMock();

/** Empties the list without changing anything else, for the empty state. */
export const clearMockLinks = () => {
  store = [];
};

/**
 * Adds `count` plain links, newest first like the rest.
 *
 * The seed is five on purpose — enough to show every status and short enough
 * to read — which is one page and therefore no pager at all. This is how the
 * paging gets exercised without making the five into fifty for everyone.
 */
export const addMockLinks = (count: number) => {
  const extra: Link[] = Array.from({ length: count }, (_, index) => {
    nextId += 1;
    return {
      id: `lnk_${nextId}`,
      slug: `bulk${nextId}`,
      title: `Bulk link ${index + 1}`,
      destinationUrl: `https://example.com/bulk/${index + 1}`,
      clerkUserId: MOCK_OWNER_ID,
      isActive: true,
      expiresAt: null,
      createdAt: iso(-(index + 1) / 24),
      totalClicks: index,
    };
  });

  store = [...extra, ...store];
};

const generateSlug = () => {
  const alphabet =
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let slug = "";
  for (let i = 0; i < 6; i += 1) {
    slug += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return slug;
};

/**
 * Stands in for the Safe Browsing lookup that lands at step 6.
 *
 * Run on every path that sets a destination, not only on creation: changing
 * where an existing link points is the obvious way around a check that only
 * guards the first one, and §7's `PATCH` takes a `destinationUrl`.
 */
const unsafeDestinationIssue = (url: URL | undefined): FieldIssue | null =>
  url !== undefined && url.hostname.includes("malware")
    ? {
        field: "url",
        code: "unsafe-destination",
        message:
          "Google reports that destination as unsafe, so it cannot be shortened.",
      }
    : null;

export const mockCreateLink = async (
  input: CreateLinkInput,
): Promise<CreateLinkResult> => {
  await pause();
  if (settings.failure === "create") throw unavailable();

  if (settings.failure === "rate-limit") {
    throw new ApiError(
      "rate-limited",
      `That is more than ${RATE_LIMIT_PER_MINUTE} links in a minute. Wait a moment.`,
    );
  }

  const { issues, values } = collectCreateIssues(input, MOCK_HOST);
  const { url, title, alias, expiresAt: chosenExpiry } = values;

  // Two checks the validator cannot make, appended so they are reported in the
  // same pass instead of one resubmit later.
  const unsafe = unsafeDestinationIssue(url);
  if (unsafe !== null) issues.push(unsafe);

  // Anonymous, 30 days is a ceiling. §8 calls it the only layer limiting
  // damage from abuse nobody noticed, and the plan says signing in is what
  // buys a link with no end date — both of which naming 2099 in the field the
  // homepage now offers would undo. Reported rather than quietly clamped:
  // these forms' whole contract is that a value the server will not honour
  // comes back as the field's own failure.
  const anonymousLimit = iso(ANONYMOUS_EXPIRY_DAYS);
  if (
    !settings.signedIn &&
    chosenExpiry !== null &&
    chosenExpiry !== undefined &&
    chosenExpiry > anonymousLimit
  ) {
    issues.push({
      field: "expiresAt",
      code: "invalid-expiry",
      message: `Without an account a link can last ${ANONYMOUS_EXPIRY_DAYS} days at most.`,
    });
  }

  if (alias !== "" && store.some((link) => link.slug === alias)) {
    issues.push({
      field: "slug",
      code: "alias-taken",
      message: `"${alias}" is already taken.`,
    });
  }

  if (issues.length > 0) throw new ValidationError(issues);

  // By here the destination parsed — a failure to parse is an issue, and
  // issues were just thrown. The guard is for the type, and it throws rather
  // than falling back to the raw input: storing an address nothing validated
  // is the one outcome worse than a 500.
  if (url === undefined) {
    throw new Error("unreachable: a destination with no issue and no value");
  }

  nextId += 1;

  // An explicit date wins — anything past the anonymous ceiling was refused
  // above — and without one, only a session buys a link that never stops.
  const expiresAt = chosenExpiry ?? (settings.signedIn ? null : anonymousLimit);

  const link: Link = {
    id: `lnk_${nextId}`,
    // The trimmed alias, which is also the value the rules were applied to.
    // Storing `input.slug` would keep whitespace nothing validated.
    slug: alias !== "" ? alias : generateSlug(),
    destinationUrl: url.toString(),
    title: title ?? null,
    clerkUserId: settings.signedIn ? MOCK_OWNER_ID : null,
    isActive: true,
    expiresAt,
    createdAt: new Date().toISOString(),
    totalClicks: 0,
  };

  store = [link, ...store];
  return { slug: link.slug, shortUrl: `https://${MOCK_HOST}/${link.slug}` };
};

/** `q` matches title, slug and destination, per ARCHITECTURE §7. */
const matchesQuery = (link: Link, q: string) => {
  const needle = q.trim().toLowerCase();
  if (needle === "") return true;

  return [link.title ?? "", link.slug, link.destinationUrl].some((field) =>
    field.toLowerCase().includes(needle),
  );
};

/** "Ended" is anything a visitor can no longer follow, whatever stopped it. */
const matchesStatus = (link: Link, status: LinkStatusFilter) => {
  if (status === "all") return true;
  const state = linkStatus(link);
  const live = state === "live" || state === "expiring";
  return status === "live" ? live : !live;
};

export const mockListLinks = async ({
  page = 1,
  pageSize = 20,
  q = "",
  status = "all",
}: LinkQuery = {}): Promise<LinkPage> => {
  await pause();
  if (settings.failure === "list") throw unavailable();
  if (settings.failure === "session") {
    throw new ApiError("unauthenticated", "Sign in to see your links.");
  }

  // The chips count every link the search matches, not the page on screen, so
  // they are computed before the status filter and before pagination.
  const searched = store.filter((link) => matchesQuery(link, q));
  const counts: Record<LinkStatusFilter, number> = {
    all: searched.length,
    live: searched.filter((link) => matchesStatus(link, "live")).length,
    ended: searched.filter((link) => matchesStatus(link, "ended")).length,
  };

  // `ORDER BY created_at DESC`, which §3's composite index exists to supply.
  // Sorted here rather than left to insertion order: the seed is not in date
  // order, so a list that only looks sorted because new links are prepended
  // would have made the real query's ordering untested until step 4.
  const matching = searched
    .filter((link) => matchesStatus(link, status))
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  const start = (page - 1) * pageSize;

  return {
    links: matching.slice(start, start + pageSize),
    page,
    pageSize,
    totalLinks: matching.length,
    counts,
  };
};

export const mockGetLink = async (id: string): Promise<Link> => {
  await pause();
  if (settings.failure === "list") throw unavailable();

  const link = store.find((candidate) => candidate.id === id);
  if (link === undefined) {
    throw new ApiError("not-found", "That link does not exist.");
  }
  return link;
};

export const mockUpdateLink = async (
  id: string,
  input: UpdateLinkInput,
): Promise<Link> => {
  await pause();
  if (settings.failure === "create") throw unavailable();

  const link = store.find((candidate) => candidate.id === id);
  if (link === undefined) {
    throw new ApiError("not-found", "That link does not exist.");
  }

  // Collected and raised as one error, the same as creation: the edit screen
  // is the create screen in the design, so it has to be able to report every
  // field at once from the same shape.
  const { issues, values } = collectUpdateIssues(input, link, MOCK_HOST);

  const unsafe = unsafeDestinationIssue(values.url);
  if (unsafe !== null) issues.push(unsafe);

  if (issues.length > 0) throw new ValidationError(issues);

  const updated: Link = {
    ...link,
    destinationUrl:
      values.url === undefined ? link.destinationUrl : values.url.toString(),
    title: input.title === undefined ? link.title : (values.title ?? null),
    isActive: input.isActive ?? link.isActive,
    expiresAt:
      input.expiresAt === undefined
        ? link.expiresAt
        : (values.expiresAt ?? null),
  };

  store = store.map((candidate) => (candidate.id === id ? updated : candidate));
  return updated;
};

export const mockDeleteLink = async (id: string): Promise<void> => {
  await pause();
  if (settings.failure === "create") throw unavailable();

  if (!store.some((candidate) => candidate.id === id)) {
    throw new ApiError("not-found", "That link does not exist.");
  }
  // Hard delete, per §3: the row goes and the slug is free to claim again.
  store = store.filter((candidate) => candidate.id !== id);
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The longest "all time" window, however old the link is. */
/* `ALL_TIME_MAX_DAYS` is `lib/stats/window.ts`'s, imported rather than
 * copied: this fixture and the real endpoint quoting different caps is
 * exactly the drift that let step 9 ship without one. */
const ALL_TIME_DAYS = ALL_TIME_MAX_DAYS;

/** How wide a bucket is for each range. 24 hours is the only hourly one. */
const GRANULARITY: Record<LinkRange, "hour" | "day"> = {
  "24h": "hour",
  "7d": "day",
  "30d": "day",
  all: "day",
};

/**
 * The link's own age in days, uncapped.
 *
 * The display window is capped at `ALL_TIME_DAYS`; the *rate* must not be, and
 * reusing the cap here gave a link older than it a per-day figure as many
 * times too high as it was too old. Exported for that test: no seed is older
 * than the cap, so the only way to exercise it is to hand it one.
 */
export const ageInDays = (link: Link, now: number) =>
  Math.max(Math.ceil((now - new Date(link.createdAt).getTime()) / DAY_MS), 1);

/**
 * How many buckets a range covers.
 *
 * "All time" is as long as the link has existed, capped — a fixed window drew
 * clicks on days before the link was made, under a caption saying *every day
 * since it was made*.
 *
 * Exported for its own test: no seeded link is older than the cap, so the only
 * way to exercise that branch is to hand it one.
 */
export const bucketsFor = (range: LinkRange, link: Link, now: number) => {
  if (range === "24h") return 24;
  if (range === "7d") return 7;
  if (range === "30d") return 30;

  return Math.min(ageInDays(link, now), ALL_TIME_DAYS);
};

/**
 * One breakdown table whose rows account for exactly `total` clicks.
 *
 * `tail` is the aggregate row — "Other sources" — and it stays LAST however
 * large it is. Sorted with the rest it lands mid-table and reads as a source
 * or a country of its own; the design puts it at the bottom, and a bucket of
 * everything else is not a peer of the things it holds.
 *
 * APPORTIONED BY LARGEST REMAINDER, NOT ROUNDED THEN PATCHED.
 *
 * `BreakdownTable` computes each row's share against `totalClicks`, so rows
 * summing to anything else render percentages that cannot add to 100. The
 * original code rounded each row independently and lost up to fifty-five
 * clicks of the total — measured by the contract test, 1 046 of 1 101 on
 * "30d" — so every page test since step 2 rendered a table that did not add
 * up.
 *
 * My first fix was worse than the bug in three ways, and review found all
 * three: it added the shortfall to `rows[rows.length - 1]` on the assumption
 * that the aggregate row was there, which it is not when the tail rounds to
 * zero and is filtered out — so the correction landed on the SMALLEST named
 * row and broke the descending order. It also fired on OVERSHOOT, subtracting
 * from the aggregate row until it read "Other sources / 0 / 0%", reinstating
 * the zero row the filter exists to remove. And its `rows.length > 0` guard
 * skipped the case where the whole invariant is most visible: a one-click
 * window where every row rounds away, leaving the page to show "1 click"
 * beside "Nothing to show for this range".
 *
 * Largest remainder removes all three rather than patching them. Floor every
 * share, then hand the leftover units one at a time to the largest fractional
 * remainders. The parts sum to the whole BY CONSTRUCTION — there is no
 * shortfall to place, no overshoot to subtract, and with `total > 0` at least
 * one row is non-zero, so the empty-table case cannot arise either.
 */
const breakdown = (
  entries: [string, number][],
  total: number,
  tail: [string, number] | null = null,
): Breakdown[] => {
  // No clicks, no rows — the page's own empty state, not a table of zeroes.
  if (total <= 0) return [];

  const all = [...entries, ...(tail === null ? [] : [tail])];
  const weight = all.reduce((sum, [, share]) => sum + share, 0);
  if (weight <= 0) return [];

  /*
   * Floor first, and keep each row's fractional part: that remainder is what
   * decides who gets the leftover units, and it is why this is apportionment
   * rather than rounding.
   */
  const apportioned = all.map(([name, share], index) => {
    const exact = (share / weight) * total;
    const floor = Math.floor(exact);
    return { name, clicks: floor, remainder: exact - floor, index };
  });

  let leftover =
    total - apportioned.reduce((sum, entry) => sum + entry.clicks, 0);

  // Largest remainder first; `index` breaks ties so the fixture is stable
  // across calls rather than depending on sort implementation.
  const byRemainder = [...apportioned].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const entry of byRemainder) {
    if (leftover <= 0) break;
    entry.clicks += 1;
    leftover -= 1;
  }

  const isTail = (entry: { index: number }) =>
    tail !== null && entry.index === all.length - 1;

  const named = apportioned
    .filter((entry) => !isTail(entry) && entry.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks)
    .map(({ name, clicks }) => ({ name, clicks }));

  const aggregate = apportioned.find(
    (entry) => isTail(entry) && entry.clicks > 0,
  );

  return aggregate === undefined
    ? named
    : [...named, { name: aggregate.name, clicks: aggregate.clicks }];
};

export const mockGetStats = async (
  id: string,
  range: LinkRange,
): Promise<Stats> => {
  await pause();
  if (settings.failure === "stats") throw unavailable();

  /*
   * ANY ID ANSWERS, not just a seeded one. `getLink` became a real Postgres
   * read at step 7 while this stayed mocked, so `/dashboard/:id` loaded its
   * header from the database and then failed every stats range — the detail
   * page was broken for every link anyone actually created.
   *
   * A link the store has never heard of borrows the fixture's shape, so the
   * screen renders numbers that are plainly invented rather than an error
   * state that is simply wrong. Steps 9 and 10 replace this with the real
   * queries, and this fallback goes with them.
   */
  const seeded = store.find((candidate) => candidate.id === id);
  const link = seeded ?? (store.length > 0 ? { ...store[0], id } : undefined);
  if (link === undefined) {
    throw new ApiError("not-found", "That link does not exist.");
  }

  const now = Date.now();
  const granularity = GRANULARITY[range];
  const buckets = bucketsFor(range, link, now);
  const step = granularity === "hour" ? HOUR_MS : DAY_MS;

  // **A total, then spread over the buckets that will carry it.**
  //
  // Three things broke this, each in its own way:
  //
  //  - dividing `totalClicks` by the bucket count made every range sum to the
  //    same number, so the selector changed the column count and nothing else:
  //    1,284 clicks all time, ~1,000 of them "in the last 24 hours".
  //  - a rate over the link's whole life, applied across a range wider than
  //    that life, overshot it: 656 clicks "in 30 days" for a 12-day-old link
  //    with 317 to its name.
  //  - a rate over every bucket rather than the ones that carry data — the
  //    quiet rule drops about one in five — could never sum back to the link's
  //    own total, which the card beside the chart shows.
  //
  // So: the window is never longer than the link's life, the target is the
  // share of its clicks that window holds, and it is divided by the buckets
  // that actually emit — found first, because the quiet rule and the link's
  // birthday both remove some.
  const createdAt = new Date(link.createdAt).getTime();
  const ageDays = ageInDays(link, now);

  const carrying: number[] = [];
  for (let offset = buckets - 1; offset >= 0; offset -= 1) {
    // `offset !== 0` because `(0 * 7) % 5` is zero: the newest bucket was
    // quiet for every link, so the chart's last column was always empty and
    // the last click was always a whole bucket stale.
    const quiet =
      offset !== 0 && (offset * 7) % 5 === 0 && link.totalClicks > 0;
    if (quiet) continue;

    // Nothing before the link existed. A range stays as wide as it says — ask
    // for 30 days and the axis has 30 columns — but a `GROUP BY` over clicks
    // has no rows before the first one, so those buckets are simply empty and
    // the client fills them with zeros.
    const start = Math.floor((now - offset * step) / step) * step;
    if (start + step <= createdAt) continue;

    carrying.push(offset);
  }

  const daysInWindow = Math.min(
    granularity === "hour" ? buckets / 24 : buckets,
    ageDays,
  );
  const target = link.totalClicks * (daysInWindow / ageDays);

  // The variation is normalised against its own sum rather than divided by the
  // bucket count, so the series lands on the target exactly instead of
  // whatever the variations happened to average over this many buckets — a
  // 42-click link reported 43.
  const spread = carrying.map((offset) => 0.6 + ((offset * 13) % 9) / 10);
  const weight = spread.reduce((sum, share) => sum + share, 0) || 1;

  const series: SeriesPoint[] = [];

  // Deliberately sparse: the buckets dropped above are absent, not zero. §6
  // fills gaps client-side, and a dense series here would hide whether that
  // works.
  //
  // The variation is deliberately not random: it is a pure function of the
  // bucket's offset, so the same link draws the same chart on every reload — a
  // mock that varies makes every screenshot and every Playwright assertion
  // differ between runs for no reason. The constant is coprime with its
  // modulus, which is all it is chosen for: it spreads the volumes around
  // instead of repeating a short cycle.
  //
  // The remainder is carried rather than each bucket rounded on its own, which
  // biases upward on small numbers: a 42-click link reported 43 all time.
  let exact = 0;
  let allocated = 0;

  carrying.forEach((offset, index) => {
    exact += (target * spread[index]) / weight;
    const clicks = Math.max(Math.round(exact) - allocated, 0);
    allocated += clicks;

    if (clicks > 0) {
      const start = Math.floor((now - offset * step) / step) * step;
      series.push({ at: new Date(start).toISOString(), clicks });
    }
  });

  const totalClicks = series.reduce((sum, point) => sum + point.clicks, 0);
  const newest = series.at(-1);

  const bucketStart = Math.floor(now / step) * step;

  return {
    range,
    granularity,
    buckets,
    /*
     * The oldest bucket's boundary, matching the real endpoint's `start`. The
     * fixture has to carry it too, or the chart's own tests would pass against
     * a shape the API does not send.
     */
    start: new Date(bucketStart - (buckets - 1) * step).toISOString(),
    totalClicks,
    // Across the range, not per day: the constant pepper is what makes that
    // countable at all.
    uniqueVisitors: Math.round(totalClicks * 0.62),
    // A moment inside the newest bucket, not the bucket's own start. `at` is a
    // boundary by contract, and the real figure is `max(ts)` — rendered to the
    // minute, a boundary would read as exactly midnight every time.
    lastClickAt:
      newest === undefined
        ? null
        : new Date(
            Math.min(new Date(newest.at).getTime() + step * 0.4, now),
          ).toISOString(),
    series,
    referrers: breakdown(
      [
        ["news.ycombinator.com", 47],
        ["github.com", 18],
        // §6 coalesces a null referrer; the design labels it this way.
        ["Direct or unknown", 17],
        ["t.co", 7],
        ["lobste.rs", 4],
        ["reddit.com", 3],
      ],
      totalClicks,
      ["Other sources", 5],
    ),
    countries: breakdown(
      [
        ["United States", 36],
        ["Germany", 11],
        ["United Kingdom", 8],
        ["India", 8],
        ["Canada", 5],
        ["France", 4],
      ],
      totalClicks,
      ["Other countries", 27],
    ),
    devices: breakdown(
      [
        ["Desktop", 68],
        ["Mobile", 30],
        ["Tablet", 2],
      ],
      totalClicks,
    ),
  };
};

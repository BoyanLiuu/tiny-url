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
  type Stats,
  type UpdateLinkInput,
} from "@/lib/api/types";
import { collectCreateIssues, collectUpdateIssues } from "@/lib/links/validate";
import { linkStatus } from "@/lib/links/status";

export const MOCK_HOST = "tiny-url.vercel.app";

/** The signed-in owner every seeded link belongs to. Step 7 replaces this with Clerk. */
export const MOCK_OWNER_ID = "user_mock_owner";

/** The login the header prints. The design file's own placeholder account. */
export const MOCK_OWNER_NAME = "samrivera";

/**
 * The same account's display name, which is the only thing the avatar's `SR`
 * can come from — the login is one word, so initials taken from it read `SA`.
 * Clerk's session carries both, and step 7 reads them from there.
 */
export const MOCK_OWNER_DISPLAY_NAME = "Sam Rivera";

const ANONYMOUS_EXPIRY_DAYS = 30;
const RATE_LIMIT_PER_MINUTE = 5;

/** What the screens can force, so each designed state is reachable on demand. */
export type MockFailure = "none" | "list" | "stats" | "create" | "rate-limit";

type MockSettings = {
  latencyMs: number;
  failure: MockFailure;
  signedIn: boolean;
};

const settings: MockSettings = {
  latencyMs: 400,
  failure: "none",
  signedIn: true,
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

export const resetMock = () => {
  store = seed();
  nextId = store.length;
  settings.latencyMs = 400;
  settings.failure = "none";
  settings.signedIn = true;
};

resetMock();

/** Empties the list without changing anything else, for the empty state. */
export const clearMockLinks = () => {
  store = [];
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

const DAYS_IN_RANGE: Record<LinkRange, number> = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  all: 45,
};

const breakdown = (
  entries: [string, number][],
  total: number,
): { name: string; clicks: number }[] => {
  const weight = entries.reduce((sum, [, share]) => sum + share, 0);
  return entries
    .map(([name, share]) => ({
      name,
      clicks: Math.round((share / weight) * total),
    }))
    .filter((row) => row.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks);
};

export const mockGetStats = async (
  id: string,
  range: LinkRange,
): Promise<Stats> => {
  await pause();
  if (settings.failure === "stats") throw unavailable();

  const link = store.find((candidate) => candidate.id === id);
  if (link === undefined) {
    throw new ApiError("not-found", "That link does not exist.");
  }

  const days = DAYS_IN_RANGE[range];
  const series: { day: string; clicks: number }[] = [];

  // Deliberately sparse: quiet days are absent, not zero. §6 fills gaps
  // client-side, and a dense series here would hide whether that works.
  //
  // The arithmetic is deliberately not random. Both expressions are pure
  // functions of the day's offset, so the same link draws the same chart on
  // every reload — a mock that varies makes every screenshot and every
  // Playwright assertion differ between runs for no reason. The constants are
  // coprime with their moduli, which is all they are chosen for: it spreads
  // the quiet days and the volumes around instead of repeating a short cycle.
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const quiet = (offset * 7) % 5 === 0 && link.totalClicks > 0;
    if (quiet) continue;

    const day = new Date(Date.now() - offset * 24 * 60 * 60 * 1000);
    const clicks = Math.round(
      (link.totalClicks / Math.max(days, 1)) * (0.6 + ((offset * 13) % 9) / 10),
    );
    if (clicks > 0)
      series.push({ day: day.toISOString().slice(0, 10), clicks });
  }

  const totalClicks = series.reduce((sum, point) => sum + point.clicks, 0);

  return {
    range,
    totalClicks,
    uniqueVisitors: Math.round(totalClicks * 0.62),
    series,
    referrers: breakdown(
      [
        ["github.com", 34],
        ["news.ycombinator.com", 22],
        ["direct", 18],
        ["t.co", 9],
        ["lobste.rs", 5],
      ],
      totalClicks,
    ),
    countries: breakdown(
      [
        ["United States", 38],
        ["Germany", 17],
        ["United Kingdom", 12],
        ["France", 7],
        ["Canada", 6],
      ],
      totalClicks,
    ),
    devices: breakdown(
      [
        ["Desktop", 61],
        ["Mobile", 34],
        ["Tablet", 5],
      ],
      totalClicks,
    ),
    operatingSystems: breakdown(
      [
        ["macOS", 41],
        ["Windows", 28],
        ["iOS", 18],
        ["Android", 13],
      ],
      totalClicks,
    ),
    browsers: breakdown(
      [
        ["Chrome", 52],
        ["Safari", 29],
        ["Firefox", 12],
        ["Edge", 7],
      ],
      totalClicks,
    ),
  };
};

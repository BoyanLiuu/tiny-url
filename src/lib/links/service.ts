import type { Link as LinkRow, PrismaClient } from "@/generated/prisma/client";
import { ApiError, type FieldIssue, ValidationError } from "@/lib/api/types";
import type { Link } from "@/lib/api/types";
import type { Counter } from "@/lib/links/counter";
import type { SafeBrowsing } from "@/lib/links/safe-browsing";
import { collectCreateIssues } from "@/lib/links/validate";
import { codeForCounter } from "@/lib/slug";

/**
 * The only writer of `links`. ARCHITECTURE §7, §4.
 *
 * The route handler is the boundary, not the behaviour: it parses the body,
 * resolves the Clerk session and calls in here. Nothing in this module knows
 * about HTTP, and nothing outside it writes the table.
 */

/** §4: the retry is a backstop, not the mechanism. Three attempts, then fail. */
const MAX_ATTEMPTS = 3;

/** §3: an ownerless link always has an end date, defaulted here. */
export const ANONYMOUS_EXPIRY_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Prisma's unique violation. The create path reads it rather than trusting a pre-check. */
const UNIQUE_VIOLATION = "P2002";

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === UNIQUE_VIOLATION;

const aliasTakenIssue = (alias: string): FieldIssue => ({
  field: "slug",
  code: "alias-taken",
  message: `"${alias}" is already taken.`,
});

export type CreateLinkCommand = {
  url: string;
  slug?: string;
  title?: string | null;
  /** An ISO instant, never a calendar day — see §7 and the decision log. */
  expiresAt?: string | null;
  /** Null for anonymous creation, which is the product and not an edge case. */
  clerkUserId: string | null;
};

export type CreateLinkDeps = {
  db: PrismaClient;
  counter: Counter;
  /** §4: odd and not a multiple of 31, or the scramble is not one-to-one. */
  scrambleKey: bigint;
  /** This deployment's own host, so a link cannot point back at it. */
  ownHost: string;
  /** Injected so a test can fix the clock the 30-day default is measured from. */
  now?: () => Date;
  /**
   * §8's third layer. Omitted means no checking — `allowAllDestinations()` is
   * the way to say that deliberately.
   *
   * It lives in the service rather than the route because §7 requires its
   * verdict to arrive with the other field failures: the design's create screen
   * shows a bad address and a flagged destination together, and a check run
   * after validation threw would be a resubmit later.
   */
  safeBrowsing?: SafeBrowsing;
};

/** The API's shape, from a database row. §3's `totalClicks` is derived, not stored. */
export const toLink = (row: LinkRow, totalClicks = 0): Link => ({
  id: row.id,
  slug: row.slug,
  destinationUrl: row.destinationUrl,
  title: row.title,
  clerkUserId: row.clerkUserId,
  isActive: row.isActive,
  expiresAt: row.expiresAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  totalClicks,
});

/**
 * Create one link.
 *
 * TWO PASSES, AND THE SECOND ONE IS THE AUTHORITY.
 *
 * The first pass collects every field failure at once, because §7 requires it:
 * the design's create screen reports a bad address and a reserved alias
 * together, not a resubmit apart. A taken alias is part of that pass, which
 * means reading the table before writing it.
 *
 * §4 says checking a slug first is "a race, not a check", and it is right —
 * but it is an argument about what may be *relied on*, not about what may be
 * reported. So the pre-check exists to put `alias-taken` in the same response
 * as the other failures, and the unique constraint below is what actually
 * decides: if someone takes the alias between the read and the write, the
 * violation still answers `alias-taken` rather than a 500.
 *
 * THE INSERT IS OPTIMISTIC AND ITS RETRY COVERS TWO CASES, only one rare:
 *
 *   - a counter that reissued numbers after a failover, so a generated code is
 *     already in the table;
 *   - a generated code landing on a custom alias someone already claimed,
 *     which §4 calls expected rather than rare — aliases span all of base62,
 *     so a growing counter will eventually produce one. It quietly consumes a
 *     counter value, which costs nothing because only uniqueness matters.
 *
 * A CUSTOM ALIAS IS NEVER RETRIED. Taking the next counter value would hand
 * back a link nobody asked for; §4 says a collision there returns 409 with a
 * clear message, not a silently generated slug.
 */
export const createLink = async (
  command: CreateLinkCommand,
  deps: CreateLinkDeps,
): Promise<Link> => {
  const now = deps.now?.() ?? new Date();
  const anonymous = command.clerkUserId === null;

  const { issues, values } = collectCreateIssues(
    {
      url: command.url,
      slug: command.slug,
      title: command.title,
      expiresAt: command.expiresAt,
    },
    deps.ownHost,
    now,
  );
  const { url, title, alias, expiresAt: chosenExpiry } = values;

  /*
   * Anonymous, 30 days is a ceiling. §8 calls it the only layer limiting
   * damage from abuse nobody noticed, and the plan says signing in is what
   * buys a link with no end date — both of which naming 2099 in the field the
   * homepage offers would undo. Reported rather than quietly clamped: these
   * forms' contract is that a value the server will not honour comes back as
   * the field's own failure.
   */
  const anonymousLimit = new Date(
    now.getTime() + ANONYMOUS_EXPIRY_DAYS * DAY_MS,
  );
  if (
    anonymous &&
    chosenExpiry !== null &&
    chosenExpiry !== undefined &&
    new Date(chosenExpiry) > anonymousLimit
  ) {
    issues.push({
      field: "expiresAt",
      code: "invalid-expiry",
      message: `Without an account a link can last ${ANONYMOUS_EXPIRY_DAYS} days at most.`,
    });
  }

  /*
   * §8's Safe Browsing lookup, appended to the same pass. It fails open by
   * design — see `safe-browsing.ts` — so a null here means either "nothing
   * against it" or "could not ask", and the two are deliberately
   * indistinguishable to this caller.
   *
   * Only asked when the URL parsed. There is nothing to look up otherwise, and
   * sending Google a string that is not a URL spends a request to be told so.
   */
  if (url !== undefined && deps.safeBrowsing !== undefined) {
    const unsafe = await deps.safeBrowsing.check(url.toString());
    if (unsafe !== null) issues.push(unsafe);
  }

  // The reporting half of the alias check. See the note above on why this is
  // not the one that decides.
  if (alias !== "") {
    const taken = await deps.db.link.findUnique({
      where: { slug: alias },
      select: { id: true },
    });
    if (taken !== null) issues.push(aliasTakenIssue(alias));
  }

  if (issues.length > 0) throw new ValidationError(issues);

  /*
   * By here the destination parsed — a failure to parse is an issue, and
   * issues were just thrown. The guard is for the type, and it throws rather
   * than falling back to the raw input: storing an address nothing validated
   * is the one outcome worse than a 500.
   */
  if (url === undefined) {
    throw new Error("unreachable: a destination with no issue and no value");
  }

  // An explicit date wins — anything past the anonymous ceiling was refused
  // above — and without one, only a session buys a link that never stops.
  const expiresAt =
    chosenExpiry !== null && chosenExpiry !== undefined
      ? new Date(chosenExpiry)
      : anonymous
        ? anonymousLimit
        : null;

  const custom = alias !== "" ? alias : undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const slug =
      custom ?? codeForCounter(await nextCode(deps), deps.scrambleKey);

    try {
      const row = await deps.db.link.create({
        data: {
          slug,
          destinationUrl: url.toString(),
          title: title ?? null,
          clerkUserId: command.clerkUserId,
          expiresAt,
        },
      });
      return toLink(row);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;

      // Lost the race the pre-check cannot close. Same answer the pre-check
      // would have given, so the caller sees one behaviour either way.
      if (custom !== undefined)
        throw new ValidationError([aliasTakenIssue(custom)]);
    }
  }

  /*
   * Three generated codes in a row collided. The scramble is a bijection, so
   * that cannot come from the codes themselves — it means the counter is
   * handing back numbers it has already issued, the failover case §4 names,
   * and a fourth attempt would collide too. Failing beats looping: §4 caps the
   * attempts, and a create that hangs is worse than one that reports.
   */
  throw new ApiError(
    "unavailable",
    "Couldn’t allocate a short code just now. Try again in a moment.",
  );
};

/**
 * The next counter value, or §7's 503.
 *
 * §4 and §10 both say that if Redis is unavailable, LINK CREATION STOPS — this
 * is where that becomes a status rather than whatever the HTTP client threw.
 * Without it a store that is down surfaces as `TypeError: fetch failed` from
 * inside the service, and every caller has to know what a counter is made of
 * to recognise it.
 *
 * The original error is kept as `cause`, so the reason is still in the logs
 * while the recipient gets a sentence they can act on.
 */
const nextCode = async (deps: CreateLinkDeps): Promise<bigint> => {
  try {
    return await deps.counter.next();
  } catch (error) {
    throw new ApiError(
      "unavailable",
      "Couldn’t allocate a short code just now. Try again in a moment.",
      { cause: error },
    );
  }
};

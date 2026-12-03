import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api/types";
import type {
  Link,
  LinkPage,
  LinkQuery,
  LinkStatusFilter,
  UpdateLinkInput,
} from "@/lib/api/types";
import { collectUpdateIssues } from "@/lib/links/validate";
import { ValidationError } from "@/lib/api/types";
import { toLink } from "@/lib/links/service";

/**
 * The dashboard's reads and writes. ARCHITECTURE §7.
 *
 * OWNERSHIP IS AN EXPLICIT FILTER IN EVERY ONE OF THESE, never inferred from
 * the id in the path. §7 is blunt about why: proving who is calling is not the
 * same as proving they may act, and an id in a URL is a guess anyone can make.
 * RLS is the backstop, not the authorization model — so `clerkUserId` appears
 * in every `where` below, including the ones that already have a primary key.
 *
 * A LINK THAT IS NOT YOURS ANSWERS 404. "No such link" and "not your link" are
 * the same outcome deliberately: a 403 would confirm the id exists, which is
 * all an enumeration needs. It also matches §3's rule that a deleted slug
 * reads as never having existed.
 */

const PAGE_SIZE = 20;

const notFound = () =>
  new ApiError("not-found", "That link isn’t here any more.");

/**
 * `status` as SQL. §3 stores `is_active` and `expires_at` and no third column,
 * so the derived state is a predicate rather than a value.
 *
 * `live` is what `linkStatus` calls live OR expiring — a link expiring on
 * Friday is still live today, and the chips only offer two buckets. `ended` is
 * its negation, which is paused OR run out.
 */
const statusWhere = (
  status: LinkStatusFilter,
  now: Date,
): Prisma.LinkWhereInput => {
  const unexpired: Prisma.LinkWhereInput = {
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };

  if (status === "live") return { AND: [{ isActive: true }, unexpired] };
  if (status === "ended") {
    return { NOT: { AND: [{ isActive: true }, unexpired] } };
  }
  return {};
};

/**
 * `q` as SQL. §7: matches title, slug and destination.
 *
 * `insensitive` rather than lowering both sides, so Postgres can still use an
 * index if one is ever added for this. It is a sequential scan today, which is
 * correct at N4's ten thousand links per account and is the kind of thing to
 * measure before indexing.
 */
const queryWhere = (q: string): Prisma.LinkWhereInput => {
  /*
   * `%` AND `_` ARE ESCAPED, because Prisma does not do it. `contains` becomes
   * `ILIKE '%term%'` with the term interpolated as a parameter — safe from
   * injection, and not safe from WILDCARDS: a search for `%` matched every
   * link the owner has, and the chip counts agreed with it. `_` is the
   * single-character one and is quieter but the same mistake.
   *
   * Backslash first, or escaping the others would escape its own escapes.
   */
  const needle = q
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
  if (needle === "") return {};

  return {
    OR: [
      { title: { contains: needle, mode: "insensitive" } },
      { slug: { contains: needle, mode: "insensitive" } },
      { destinationUrl: { contains: needle, mode: "insensitive" } },
    ],
  };
};

/**
 * One page of the owner's links, with the chips' counts.
 *
 * THE COUNTS COVER EVERY LINK THE SEARCH MATCHES, not the page on screen,
 * which is §7's reason for answering them here rather than in the browser. So
 * they are computed before the status filter and before pagination — three
 * counts and one page, in one round trip.
 */
export const listLinks = async (
  db: PrismaClient,
  clerkUserId: string,
  query: LinkQuery = {},
  now = new Date(),
): Promise<LinkPage> => {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const pageSize = Math.max(1, Math.trunc(query.pageSize ?? PAGE_SIZE));
  const status = query.status ?? "all";

  // Every query below carries both of these: the owner, and the search.
  const owned: Prisma.LinkWhereInput = {
    clerkUserId,
    ...queryWhere(query.q ?? ""),
  };
  const matching: Prisma.LinkWhereInput = {
    AND: [owned, statusWhere(status, now)],
  };

  const [rows, totalLinks, all, live] = await db.$transaction([
    db.link.findMany({
      where: matching,
      // §3's composite index exists to supply this ordering, so the plan loses
      // its `Sort` node.
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { clicks: true } } },
    }),
    db.link.count({ where: matching }),
    db.link.count({ where: owned }),
    db.link.count({ where: { AND: [owned, statusWhere("live", now)] } }),
  ]);

  const counts: Record<LinkStatusFilter, number> = {
    all,
    live,
    // Derived rather than counted: the two buckets partition the set, so a
    // third query would be a chance for the three to disagree.
    ended: all - live,
  };

  return {
    links: rows.map((row) => toLink(row, row._count.clicks)),
    page,
    pageSize,
    totalLinks,
    counts,
  };
};

/** One link, by id, if it is yours. §7: 404 when it is not. */
export const getLink = async (
  db: PrismaClient,
  clerkUserId: string,
  id: string,
): Promise<Link> => {
  const row = await db.link.findFirst({
    // `findFirst` and not `findUnique`: the ownership filter is part of the
    // question, and `findUnique` only takes a unique key.
    where: { id, clerkUserId },
    include: { _count: { select: { clicks: true } } },
  });

  if (row === null) throw notFound();
  return toLink(row, row._count.clicks);
};

/**
 * Change a link's destination, title, expiry or live switch.
 *
 * §7's `PATCH` takes no slug: the short address is the one thing a link cannot
 * take back, because people already hold it.
 *
 * An absent key means "leave it alone", which is not the same as clearing it —
 * `collectUpdateIssues` is what distinguishes them, and it needs the current
 * row to judge an expiry that has already passed.
 */
export const updateLink = async (
  db: PrismaClient,
  clerkUserId: string,
  id: string,
  input: UpdateLinkInput,
  ownHost: string,
): Promise<Link> => {
  // Read first, because the validation rules need the stored expiry — and
  // because this is how a link that is not yours becomes a 404 before any
  // write is attempted.
  const current = await getLink(db, clerkUserId, id);

  const { issues, values } = collectUpdateIssues(input, current, ownHost);
  if (issues.length > 0) throw new ValidationError(issues);

  const row = await db.link.update({
    /*
     * BOTH COLUMNS IN THE `where`, even though `id` alone is unique. Prisma
     * allows it here and it is the difference between a write that is scoped
     * to the owner and one that merely followed a read that was: between the
     * two, someone else's `PATCH` cannot land on this row.
     */
    where: { id, clerkUserId },
    data: {
      ...(values.url !== undefined
        ? { destinationUrl: values.url.toString() }
        : {}),
      ...(input.title !== undefined ? { title: values.title ?? null } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.expiresAt !== undefined
        ? {
            expiresAt:
              values.expiresAt === null || values.expiresAt === undefined
                ? null
                : new Date(values.expiresAt),
          }
        : {}),
    },
    include: { _count: { select: { clicks: true } } },
  });

  return toLink(row, row._count.clicks);
};

/**
 * Remove a link outright. §3, §7.
 *
 * A hard delete: the row goes, its clicks cascade, and the slug is free to
 * claim again — which is why §3 says a deleted link reads as though it never
 * existed rather than as one that ended. `is_active` is the separate
 * reversible switch, not what this sets.
 */
export const deleteLink = async (
  db: PrismaClient,
  clerkUserId: string,
  id: string,
): Promise<void> => {
  const { count } = await db.link.deleteMany({ where: { id, clerkUserId } });

  /*
   * `deleteMany` rather than `delete`, for the ownership filter again —
   * `delete` takes only a unique key, so it could not carry one. The count is
   * what tells us whether anything matched, and 0 is §7's 404: either there is
   * no such link or it is not yours, and the caller is told the same thing
   * either way.
   */
  if (count === 0) throw notFound();
};

import type { PrismaClient } from "@/generated/prisma/client";
import type { RedirectTarget } from "@/lib/redirect";

/**
 * The redirect's read, and the click it records. ARCHITECTURE §5.
 *
 * Separate from `service.ts` because nothing here writes `links` — this is the
 * hot path's reader, and the only writer it has writes `clicks`.
 */

/**
 * One link by slug, in the shape the decision needs and nothing more.
 *
 * `select` rather than the whole row, because §5's cached payload is
 * `{destination, linkId, expiresAt}` and this query is what step 11 replaces
 * with that cache read. Selecting the same four columns now means the two
 * callers agree on what a link is, and the title — which the redirect must
 * never need — cannot quietly become load-bearing here.
 */
export const findRedirectTarget = async (
  db: PrismaClient,
  slug: string,
): Promise<RedirectTarget | null> => {
  // The empty slug cannot exist — aliases are 3 to 32 characters and codes are
  // 6 — and `/+` produces it. Answered without a query rather than with one
  // that is certain to miss.
  if (slug === "") return null;

  const row = await db.link.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      destinationUrl: true,
      isActive: true,
      expiresAt: true,
    },
  });

  if (row === null) return null;

  return {
    id: row.id,
    slug: row.slug,
    destinationUrl: row.destinationUrl,
    isActive: row.isActive,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
};

/**
 * One bare click row. ARCHITECTURE §5, §3.
 *
 * BARE ON PURPOSE AT THIS STEP: link and timestamp only. Step 8 adds country,
 * referrer host, device, OS, browser and the `ip_hash`, all from request
 * headers. §5 is explicit that the row lands here because "the redirect cannot
 * ship without somewhere to write", and step 8's own note is the reason not to
 * wait: a click recorded without enrichment is a row with holes in it forever,
 * and enrichment is the one thing in this design that cannot be back-filled.
 *
 * NO COUNTER IS KEPT. §5: every total is derived from `clicks`, or from
 * `link_daily` once the rollup has closed a day. A denormalised count on
 * `links` would be a second source of truth for the number this product
 * exists to report.
 */
export const recordClick = async (db: PrismaClient, linkId: string) => {
  await db.click.create({ data: { linkId } });
};

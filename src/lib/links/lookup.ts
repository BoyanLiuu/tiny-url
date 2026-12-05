import type { PrismaClient } from "@/generated/prisma/client";
import type { ClickEnrichment } from "@/lib/clicks/enrich";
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
 * One enriched click row. ARCHITECTURE §5, §3, step 8.
 *
 * THE ENRICHMENT IS COMPUTED BY THE CALLER, not here, and the reason is the
 * `after()` boundary. This runs once the response is sent, by which point
 * holding a reference to the live request is not something to rely on — so the
 * route reads the headers while it still has them and hands down six plain
 * values. It also means every field is a pure function of a header map, which
 * is what makes `enrich.test.ts` a table of strings rather than a set of
 * fabricated requests.
 *
 * `enrichment` IS OPTIONAL, and that is not politeness. Omitting it writes the
 * bare row step 5 wrote — link and timestamp — which is what a caller with no
 * request to read should produce. A seed script is the real case.
 *
 * NO COUNTER IS KEPT. §5: every total is derived from `clicks`. (§5 also says
 * "or from `link_daily` once the rollup has closed a day" — that rollup was
 * cut on 2026-12-05, so `clicks` is the only source.) A denormalised count on
 * `links` would be a second source of truth for the number this product exists
 * to report.
 */
export const recordClick = async (
  db: PrismaClient,
  linkId: string,
  enrichment?: ClickEnrichment,
) => {
  await db.click.create({ data: { linkId, ...enrichment } });
};

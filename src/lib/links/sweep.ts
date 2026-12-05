import type { PrismaClient } from "@/generated/prisma/client";

/**
 * The daily expiry sweep. ARCHITECTURE §3, IMPLEMENTATION_PLAN step 16.
 *
 * THE ONLY JOB IN THIS PROJECT THAT DELETES DATA, which is why it goes last
 * and why its predicate is as narrow as it is.
 *
 * IT IS HOUSEKEEPING, NOT CORRECTNESS. Expiry is already enforced on the
 * redirect path — `decideRedirect` answers 410 for a link past its date — so
 * nothing is broken without this and a missed run costs nothing. What it buys
 * is three things a public demo has and the design reference does not model:
 * the table would otherwise fill with 30-day anonymous links forever, their
 * aliases would stay claimed by rows nobody can see, and the enriched click
 * data on an ownerless link is invisible to EVERY user — an ownerless link
 * appears in no dashboard — so without a sweep it accumulates with no one
 * able to read it.
 *
 * OWNED LINKS ARE NEVER TOUCHED, and that is the distinction this project adds
 * to the reference, which has no accounts. An owner who set an end date set an
 * end date, not a self-destruct: a row vanishing from their dashboard that
 * they never deleted is a defect, not housekeeping. They keep the record, and
 * the redirect keeps refusing it.
 */

/**
 * The root client or a transaction's.
 *
 * Widened from `PrismaClient` so the db test can run the REAL query inside a
 * transaction it then rolls back. That is not a convenience: the sweep deletes
 * by predicate, not by id, and the `tiny_url` schema is shared with a live
 * app — a test that commits it deletes whatever else happens to match. See
 * `sweep.db.test.ts`.
 */
export type SweepClient = Pick<PrismaClient, "link">;

/** What one run did, so the route can report it and a test can assert it. */
export type SweepResult = {
  /** Links removed. Their clicks go with them by §3's cascade. */
  deleted: number;
  /** The instant the predicate was evaluated against. */
  at: string;
};

/**
 * Delete every ownerless link whose expiry has passed.
 *
 * THE PREDICATE MATCHES §3's PARTIAL INDEX EXACTLY — `clerk_user_id IS NULL`
 * and `expires_at` not null and in the past. `links_expires_at_sweep_idx`
 * carries precisely those rows and exists for precisely this query, so a
 * predicate that drifted from it would silently fall back to a full scan of a
 * table whose owned rows are most of it. The index is hand-written SQL in
 * `migrations/…_links_table/migration.sql`, because Prisma's schema DSL cannot
 * express a `WHERE` on an index.
 *
 * IDEMPOTENT BY CONSTRUCTION, which step 16 lists as an acceptance criterion.
 * There is no cursor, no marker column and nothing to reset: the second run
 * re-evaluates the same predicate against a table from which the matching rows
 * are gone, matches nothing and deletes nothing. That is worth stating because
 * the obvious alternative — marking rows swept — would introduce state that
 * can disagree with reality.
 *
 * `now` IS INJECTED so a test can place a link either side of the boundary
 * without sleeping, and `deleteMany` returns its count so the route has
 * something true to report rather than "ok".
 */
export const sweepExpiredLinks = async (
  db: SweepClient,
  now = new Date(),
): Promise<SweepResult> => {
  const { count } = await db.link.deleteMany({
    where: {
      clerkUserId: null,
      /*
       * `lte: now`, NOT `lt`, AND I CHECKED RATHER THAN ASSUMED.
       *
       * This was written as `lt` under a comment claiming `decideRedirect`
       * drew the line the same way. It does not: it treats `ends <= now` as
       * expired, with its own comment explaining that an expiry is the instant
       * the link stops, so a link expiring at midnight is dead at midnight and
       * not a millisecond later.
       *
       * So `lt` would have spared a link the redirect already refuses — the
       * sweep and the redirect disagreeing about whether a link exists, which
       * is the one thing a housekeeping job must not do.
       */
      expiresAt: { not: null, lte: now },
    },
  });

  return { deleted: count, at: now.toISOString() };
};

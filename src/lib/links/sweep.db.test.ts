// @vitest-environment node

import "dotenv/config";

import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { sweepExpiredLinks, type SweepClient } from "@/lib/links/sweep";

/**
 * The expiry sweep, against the real table. Step 16's acceptance criteria:
 * ownerless + expired goes with its clicks, owned + expired is untouched and
 * still listed, and a second run changes nothing.
 *
 * EVERY TEST RUNS INSIDE A TRANSACTION THAT IS THEN ROLLED BACK, and that is
 * the whole reason this file is shaped the way it is.
 *
 * The first version scoped its fixture and its assertions to a slug prefix —
 * and then called the sweep UNSCOPED, because the sweep deletes by PREDICATE
 * and has no notion of a prefix. So it ran the real `DELETE … WHERE
 * clerk_user_id IS NULL AND expires_at <= $1` against the shared live
 * `tiny_url` schema and asserted a GLOBAL count of 1. Any other ownerless link
 * with a past expiry would both break the assertion and be destroyed, along
 * with its clicks.
 *
 * Audited after the fact: the six ownerless links in the schema all expire in
 * January 2027, well past this file's `NOW`, so nothing was lost. That is luck
 * rather than design — a `NOW` near today would have deleted them, including
 * the one Boyan created by hand to verify step 5.
 *
 * A rollback is better than a narrower predicate: the REAL query runs, with
 * the real index and the real cascade, and the database is unchanged either
 * way.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZw${Date.now().toString(36)}`;
const OWNER = `${run}_owner`;

const NOW = new Date("2026-06-01T12:00:00.000Z");
const PAST = new Date("2026-05-31T12:00:00.000Z");
const FUTURE = new Date("2026-07-01T12:00:00.000Z");

/** Thrown to abort the transaction once the assertions have their answer. */
class Rollback extends Error {}

/**
 * Run `body` in a transaction and roll it back, returning whatever it
 * returned. Prisma rolls back when the callback throws, so the throw IS the
 * rollback — there is no other way to ask for one.
 */
const inRollback = async <T>(body: (tx: SweepClient) => Promise<T>) => {
  let result: T | undefined;
  try {
    await db.$transaction(async (tx) => {
      result = await body(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return result as T;
};

/** Create a link inside the transaction, so it vanishes with everything else. */
const make = (
  tx: SweepClient,
  key: string,
  owner: string | null,
  expiresAt: Date | null,
) =>
  tx.link.create({
    data: {
      slug: `${run}-${key}`,
      destinationUrl: `https://example.com/${key}`,
      clerkUserId: owner,
      expiresAt,
    },
  });

/** Which of this run's slugs survive, as sorted keys. */
const survivors = async (tx: SweepClient) => {
  const rows = await tx.link.findMany({
    where: { slug: { startsWith: run } },
    select: { slug: true },
  });
  return rows.map((row) => row.slug.replace(`${run}-`, "")).sort();
};

describe.runIf(ENABLED)("the expiry sweep", () => {
  afterAll(async () => {
    /*
     * Nothing to clean: every test rolled back. The sweep is still run here
     * as a guard — if a future edit drops the rollback, this leaves no debris
     * behind for the next run to trip over.
     */
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it("deletes an expired ownerless link and leaves everything else", async () => {
    /*
     * All five cases in one table, because the dangerous failure is deleting
     * too MUCH: a test with only the happy case passes against
     * `deleteMany({})`.
     *
     * The count is asserted as a FLOOR rather than an equality, because the
     * sweep is global by nature — a concurrent ownerless expiry in the shared
     * schema is not this test's business. What is asserted exactly is which of
     * THIS run's rows survive, which is the actual claim.
     */
    const { deleted, left } = await inRollback(async (tx) => {
      await make(tx, "anon-past", null, PAST); // the only one that should go
      await make(tx, "anon-future", null, FUTURE); // not expired
      await make(tx, "anon-never", null, null); // no expiry at all
      await make(tx, "owned-past", OWNER, PAST); // expired BUT OWNED
      await make(tx, "owned-future", OWNER, FUTURE);

      const result = await sweepExpiredLinks(tx, NOW);
      return { deleted: result.deleted, left: await survivors(tx) };
    });

    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(left).toEqual([
      "anon-future",
      "anon-never",
      "owned-future",
      "owned-past",
    ]);
  });

  it("takes the deleted link's clicks with it", async () => {
    // §3's cascade. The enriched rows on an ownerless link are invisible to
    // every user, which is one of the three reasons this job exists.
    const { before, after } = await inRollback(async (tx) => {
      const link = await make(tx, "withclicks", null, PAST);
      await tx.link.update({
        where: { id: link.id },
        data: { clicks: { create: [{}, {}] } },
      });

      const before = await tx.link.findUnique({
        where: { id: link.id },
        include: { _count: { select: { clicks: true } } },
      });

      await sweepExpiredLinks(tx, NOW);

      const after = await tx.link.findUnique({ where: { id: link.id } });
      return { before: before?._count.clicks ?? 0, after };
    });

    expect(before).toBe(2);
    // The row is gone, so its clicks are too — the cascade is the database's.
    expect(after).toBeNull();
  });

  it("leaves an expired OWNED link listed in its owner's dashboard", async () => {
    /*
     * The distinction this project adds to the design reference, which has no
     * accounts. An owner set an end date, not a self-destruct — a row
     * vanishing from their dashboard that they never deleted is a defect.
     */
    const { survived, clicks } = await inRollback(async (tx) => {
      const link = await make(tx, "kept", OWNER, PAST);
      await tx.link.update({
        where: { id: link.id },
        data: { clicks: { create: [{}] } },
      });

      await sweepExpiredLinks(tx, NOW);

      const still = await tx.link.findUnique({
        where: { id: link.id },
        include: { _count: { select: { clicks: true } } },
      });
      return { survived: still !== null, clicks: still?._count.clicks ?? 0 };
    });

    expect(survived).toBe(true);
    // Its history too: the record is the whole point of keeping it.
    expect(clicks).toBe(1);
  });

  it("is a no-op on a second run", async () => {
    /*
     * Step 16's third criterion. Idempotent by construction — no cursor, no
     * marker column, nothing to reset — so the second run's count is asserted
     * against THIS run's rows by checking the survivors rather than the global
     * count, which other rows could move.
     */
    const left = await inRollback(async (tx) => {
      await make(tx, "anon-past", null, PAST);

      await sweepExpiredLinks(tx, NOW);
      expect(await survivors(tx)).toEqual([]);

      await sweepExpiredLinks(tx, NOW);
      await sweepExpiredLinks(tx, NOW);
      return survivors(tx);
    });

    expect(left).toEqual([]);
  });

  it("agrees with the redirect about the exact expiry instant", async () => {
    /*
     * THE BOUNDARY, AND IT IS WHERE THE FIRST VERSION WAS WRONG. `lt: now`
     * read naturally and left a link `decideRedirect` already answers 410 for
     * — its rule is `ends <= now`, because an expiry is the instant the link
     * stops. A sweep one millisecond stricter than the redirect leaves rows
     * that exist and can never be served.
     */
    const left = await inRollback(async (tx) => {
      await make(tx, "exactly-now", null, NOW);
      await sweepExpiredLinks(tx, NOW);
      return survivors(tx);
    });

    expect(left).toEqual([]);
  });

  it("spares a link expiring one millisecond from now", async () => {
    // The other side of that boundary: still live, still served, still here.
    const left = await inRollback(async (tx) => {
      await make(tx, "just-alive", null, new Date(NOW.getTime() + 1));
      await sweepExpiredLinks(tx, NOW);
      return survivors(tx);
    });

    expect(left).toEqual(["just-alive"]);
  });

  it("reports the instant it evaluated, so a run is traceable", async () => {
    const result = await inRollback((tx) => sweepExpiredLinks(tx, NOW));

    expect(result.at).toBe(NOW.toISOString());
    expect(typeof result.deleted).toBe("number");
  });
});

describe.runIf(!ENABLED)("the expiry sweep", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

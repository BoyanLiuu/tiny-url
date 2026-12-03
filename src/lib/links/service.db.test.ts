// @vitest-environment node

/*
 * `.env` is loaded HERE and not in `vitest.setup.ts`, which is where it was.
 *
 * Globally, it put the shared project's `DATABASE_URL` into every test file —
 * which quietly disarmed `client.ts`'s fail-fast guard. Any unit test that
 * touched `db` by accident would have opened a real connection to a database
 * three other apps depend on, instead of throwing. Scoped to this file, the
 * only suite that wants a database is the only one that can reach one.
 *
 * First import on purpose: `@/lib/db/client` reads `process.env` when it
 * builds, and ESM evaluates these in order.
 */
import "dotenv/config";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { isValidationError } from "@/lib/api/types";
import { memoryCounter } from "@/lib/links/counter";
import { createLink, type CreateLinkDeps } from "@/lib/links/service";
import { codeForCounter } from "@/lib/slug";

/**
 * The step-4 objective's end-to-end create, against the real `links` table.
 *
 * OPT-IN, AND THAT IS NOT CAUTION FOR ITS OWN SAKE. The Supabase project is
 * shared with cadence, paste, hacker_news_clone and livepoll, and the session
 * pooler allows 15 connections for all of them together. A suite that wrote
 * to it on every `pnpm check` would be spending a shared budget on every
 * commit, so the default run uses the in-memory fake in `service.test.ts` and
 * this file needs `TINY_URL_DB_WRITE_TESTS=1` — `pnpm test:db` sets it.
 *
 * `@vitest-environment node` because the rest of the suite runs in jsdom,
 * where `pg` has no sockets to open.
 *
 * Every row it creates carries a slug under `ZZ-test-`, and `afterAll` deletes
 * exactly those. A failed assertion still runs the cleanup; a crashed process
 * does not, which is why the prefix is recognisable enough to find by hand.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const PREFIX = "ZZ-test-";

/** Unique per run, so two runs at once cannot claim the same alias. */
const run = `${PREFIX}${Date.now().toString(36)}`;

const K = 2654435761n;

const deps = (overrides: Partial<CreateLinkDeps> = {}): CreateLinkDeps => ({
  db,
  counter: memoryCounter(),
  scrambleKey: K,
  ownHost: "tiny-url.vercel.app",
  now: () => new Date("2026-12-02T12:00:00.000Z"),
  ...overrides,
});

const created: string[] = [];

/** Keeps the cleanup list honest even when an assertion fails mid-test. */
const track = <T extends { slug: string }>(link: T): T => {
  created.push(link.slug);
  return link;
};

describe.runIf(ENABLED)("createLink, against Postgres", () => {
  beforeAll(async () => {
    // Fail loudly here rather than per-test if the credentials are wrong.
    await db.$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    // `deleteMany` does not mind a slug that is already gone, which is what
    // lets the generated-code test delete its own row eagerly and still be
    // listed here.
    if (created.length > 0) {
      await db.link.deleteMany({ where: { slug: { in: created } } });
    }
    // Belt and braces, scoped to THIS run's prefix rather than the file's.
    // `startsWith: PREFIX` would have deleted a concurrent run's rows out
    // from under it — which is the opposite of what per-run uniqueness is for.
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it("writes a row that reads back with everything it was given", async () => {
    const slug = `${run}-full`;
    const link = track(
      await createLink(
        {
          url: "https://example.com/blog/launching-the-thing",
          slug,
          title: "Launch post",
          expiresAt: "2027-01-01T00:00:00.000Z",
          clerkUserId: "user_integration",
        },
        deps(),
      ),
    );

    const row = await db.link.findUnique({ where: { slug } });
    expect(row).not.toBeNull();
    expect(row).toMatchObject({
      id: link.id,
      slug,
      destinationUrl: "https://example.com/blog/launching-the-thing",
      title: "Launch post",
      clerkUserId: "user_integration",
      isActive: true,
    });
    // The instant survives the round trip through `timestamptz(3)`.
    expect(row?.expiresAt?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    // `uuid(7)`, not the mock's `lnk_1`.
    expect(link.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("issues a generated code from the counter when no alias is given", async () => {
    /*
     * The counter here is in memory, so this is not testing Redis — it is
     * testing that the slug the service stores is the code for the value it
     * was handed. Redis replaces the counter and nothing else.
     *
     * THIS IS THE ONE ROW THAT CANNOT CARRY THE `ZZ-test-` PREFIX, because a
     * generated code is the thing under test. So it is deleted by id in a
     * `finally` as well as being tracked: six base62 characters are
     * indistinguishable from a real link, and an orphan here would be
     * unfindable by hand in a shared table.
     */
    const n = BigInt(Date.now()) % 1000000n;
    const link = track(
      await createLink(
        { url: "https://example.com/generated", clerkUserId: null },
        deps({ counter: memoryCounter(n) }),
      ),
    );

    try {
      expect(link.slug).toBe(codeForCounter(n + 1n, K));
      expect(link.slug).toHaveLength(6);
      expect(
        await db.link.findUnique({ where: { slug: link.slug } }),
      ).not.toBeNull();
    } finally {
      await db.link.delete({ where: { id: link.id } });
    }
  });

  it("defaults an anonymous link to 30 days, in the database", async () => {
    const slug = `${run}-anon`;
    track(
      await createLink(
        { url: "https://example.com/anon", slug, clerkUserId: null },
        deps(),
      ),
    );

    const row = await db.link.findUnique({ where: { slug } });
    expect(row?.clerkUserId).toBeNull();
    expect(row?.expiresAt?.toISOString()).toBe("2027-01-01T12:00:00.000Z");
  });

  it("refuses a second link on the same alias, through the real constraint", async () => {
    // The point of running this against Postgres at all: `links_slug_key` is
    // what actually enforces §4's one namespace, and the fake only imitates
    // the error it raises.
    const slug = `${run}-dup`;
    track(
      await createLink(
        { url: "https://example.com/first", slug, clerkUserId: null },
        deps(),
      ),
    );

    const error = await createLink(
      { url: "https://example.com/second", slug, clerkUserId: null },
      deps(),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues[0]).toMatchObject({
      field: "slug",
      code: "alias-taken",
    });
    expect(error.status).toBe(409);

    // And only one row exists, so the refusal did not half-write anything.
    expect(await db.link.count({ where: { slug } })).toBe(1);
  });

  it("has the sweep's partial index, with both predicates intact", async () => {
    /*
     * §3's hand-written index — the one `prisma migrate diff` cannot generate,
     * because the schema DSL has no way to express a `WHERE` predicate. This
     * reads the definition back from the catalog, so a migration that dropped
     * the predicates and left a plain index on `expires_at` fails here.
     *
     * THIS DOES NOT ASSERT WHICH INDEX THE PLANNER PICKS, and the first
     * version of this test did. It passed until `clicks` arrived and the step
     * 5 suite changed the table's statistics, at which point Postgres chose
     * `links_clerk_user_id_created_at_idx` instead — both are valid index
     * scans and on a near-empty table the costs are within rounding of each
     * other. An assertion about a cost-based choice over four rows is a coin
     * toss dressed as a check.
     */
    const [index] = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'tiny_url'
         AND indexname = 'links_expires_at_sweep_idx'
    `;

    expect(index).toBeDefined();
    expect(index.indexdef).toContain("expires_at");
    expect(index.indexdef).toContain("clerk_user_id IS NULL");
    expect(index.indexdef).toContain("expires_at IS NOT NULL");
  });

  it("answers the sweep's query from an index rather than a scan", async () => {
    /*
     * The weaker claim that is actually stable: with sequential scans off the
     * query plans at all, so neither predicate is unindexable. Which index
     * wins is the planner's business and changes with the table's size.
     */
    const plan = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      return tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(
        `EXPLAIN SELECT id FROM tiny_url.links
           WHERE clerk_user_id IS NULL AND expires_at < now()`,
      );
    });

    const text = plan.map((line) => line["QUERY PLAN"]).join("\n");
    expect(text).toMatch(/Index (Only )?Scan/);
    expect(text).not.toContain("Seq Scan");
  });
});

describe.runIf(!ENABLED)("createLink, against Postgres", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    // A visible line in the default run, so "all green" never quietly means
    // "the database tests did not run".
    expect(ENABLED).toBe(false);
  });
});

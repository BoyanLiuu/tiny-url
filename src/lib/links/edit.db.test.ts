// @vitest-environment node

import "dotenv/config";

import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db/client";
import { findRedirectTarget, recordClick } from "@/lib/links/lookup";
import { deleteLink, updateLink } from "@/lib/links/queries";
import { decideRedirect } from "@/lib/redirect";

/**
 * Step 12's objective, as a TRANSITION rather than a state.
 *
 * "Changing a destination takes effect on the next visit, and switching a link
 * off makes it return 410 without deleting its history."
 *
 * WHY THIS IS NOT ALREADY COVERED. `lookup.db.test.ts` creates a row that is
 * already paused and checks `decideRedirect` calls it paused. That proves the
 * decision reads the column. It does not prove that EDITING a live link
 * changes what the next visitor gets — the write and the read are different
 * code paths, and nothing joined them.
 *
 * This project has shipped that exact mistake once already: a Playwright probe
 * confirmed a redirect by waiting six seconds and finding the destination, so
 * it verified the end state and was blind to a broken middle. Here the middle
 * IS the objective, so every test below goes through the real write
 * (`updateLink`) and then the real read (`findRedirectTarget` +
 * `decideRedirect`).
 *
 * NO CACHE INVALIDATION TO TEST. The plan put invalidation in step 11 and
 * step 11 is deferred until after deploy, so the redirect reads Postgres on
 * every visit and an edit is visible immediately by construction. Asserted
 * anyway: "by construction" is how this project's last four defects described
 * themselves.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZe${Date.now().toString(36)}`;
const OWNER = `${run}_owner`;
const OWN_HOST = "tiny-url.vercel.app";

/** What a visitor arriving at `slug` would get right now. */
const visit = async (slug: string) =>
  decideRedirect(await findRedirectTarget(db, slug), new Date());

const makeLink = async (key: string) => {
  const link = await db.link.create({
    data: {
      slug: `${run}-${key}`,
      destinationUrl: `https://example.com/${key}-before`,
      clerkUserId: OWNER,
    },
  });
  return link;
};

describe.runIf(ENABLED)("editing a link, as a visitor sees it", () => {
  afterAll(async () => {
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it("sends the NEXT visitor to the new destination", async () => {
    const link = await makeLink("dest");

    // Before: the address it was created with.
    const before = await visit(link.slug);
    expect(before).toMatchObject({ kind: "go" });
    if (before.kind !== "go") return;
    expect(before.target.destinationUrl).toBe(
      "https://example.com/dest-before",
    );

    await updateLink(
      db,
      OWNER,
      link.id,
      { destinationUrl: "https://example.com/dest-after" },
      OWN_HOST,
    );

    // After: the new one, with no intervening step. This is the assertion the
    // objective is made of.
    const after = await visit(link.slug);
    expect(after).toMatchObject({ kind: "go" });
    if (after.kind !== "go") return;
    expect(after.target.destinationUrl).toBe("https://example.com/dest-after");
  });

  it("keeps the short address when the destination changes", async () => {
    /*
     * §7's `PATCH` takes no slug, and this is why it matters to a VISITOR
     * rather than to an API consumer: people already hold the old address. An
     * edit that changed it would break every link already sent.
     */
    const link = await makeLink("slugkeep");

    await updateLink(
      db,
      OWNER,
      link.id,
      { destinationUrl: "https://example.com/moved" },
      OWN_HOST,
    );

    const row = await db.link.findUnique({ where: { id: link.id } });
    expect(row?.slug).toBe(link.slug);
    // And the old address still resolves, which is the point.
    expect(await visit(link.slug)).toMatchObject({ kind: "go" });
  });

  describe("switching a link off", () => {
    it("turns a working link into a 410 AND KEEPS ITS CLICKS", async () => {
      /*
       * Both halves in one test on purpose: §3's switch is the REVERSIBLE half
       * of the pair delete completes, so "stopped" and "still has its history"
       * are one property. A switch that quietly cascaded its clicks would pass
       * a test that only checked the status.
       */
      const link = await makeLink("off");
      await recordClick(db, link.id);
      await recordClick(db, link.id);

      expect(await visit(link.slug)).toMatchObject({ kind: "go" });
      expect(await db.click.count({ where: { linkId: link.id } })).toBe(2);

      await updateLink(db, OWNER, link.id, { isActive: false }, OWN_HOST);

      // §5: a link that existed and was stopped is 410 — gone, not missing.
      expect(await visit(link.slug)).toMatchObject({ kind: "paused" });
      // The history is the half that is easy to lose silently.
      expect(await db.click.count({ where: { linkId: link.id } })).toBe(2);
      /*
       * A STOPPED LINK ALSO ACCRUES NOTHING, and that is NOT asserted here —
       * a review pointed out the test which claimed to do so could not fail,
       * because `visit()` only reads the decision and never records a click,
       * so the count is zero for a live link too. Deleting it beat keeping a
       * green line that proved nothing.
       *
       * The route records only on its `go` branch, inside `after()`, which has
       * no request scope in a test. Verified over HTTP against the dev server
       * instead: a link switched off answered 410 and its click count stayed
       * at 2 across that visit. The automated version belongs in the deferred
       * Playwright specs.
       */
      // And the row itself is still there, holding its alias.
      expect(await db.link.count({ where: { id: link.id } })).toBe(1);
    });

    it("is reversible, which is what makes it not a delete", async () => {
      const link = await makeLink("back");

      await updateLink(db, OWNER, link.id, { isActive: false }, OWN_HOST);
      expect(await visit(link.slug)).toMatchObject({ kind: "paused" });

      await updateLink(db, OWNER, link.id, { isActive: true }, OWN_HOST);
      expect(await visit(link.slug)).toMatchObject({ kind: "go" });
    });
  });

  it("an expiry set in the past stops the link on the next visit", async () => {
    // The other way a link ends, and the one the owner sets rather than
    // toggles. `collectUpdateIssues` refuses a past date on a live link, so
    // this goes through the column directly — the point here is the REDIRECT's
    // reading of it, not the form's validation, which `validate.test.ts` owns.
    const link = await makeLink("expire");
    expect(await visit(link.slug)).toMatchObject({ kind: "go" });

    await db.link.update({
      where: { id: link.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    expect(await visit(link.slug)).toMatchObject({ kind: "expired" });
  });

  it("a deleted link reads as never having existed, unlike a stopped one", async () => {
    /*
     * The contrast step 12 is half of. Stopped: 410, row kept, clicks kept,
     * alias held. Deleted: 404, and the alias is free again — §3's "as though
     * it never existed".
     */
    const link = await makeLink("gone");
    await recordClick(db, link.id);

    await deleteLink(db, OWNER, link.id);

    const decision = await visit(link.slug);
    expect(decision.kind).toBe("missing");
    expect(await db.click.count({ where: { linkId: link.id } })).toBe(0);

    // Claimable again, which a stopped link's alias is not.
    const reclaimed = await db.link.create({
      data: { slug: link.slug, destinationUrl: "https://example.com/new" },
    });
    expect(reclaimed.slug).toBe(link.slug);
  });
});

describe.runIf(!ENABLED)("editing a link, as a visitor sees it", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

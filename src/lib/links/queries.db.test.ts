// @vitest-environment node

import "dotenv/config";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import { db } from "@/lib/db/client";
import {
  deleteLink,
  getLink,
  listLinks,
  updateLink,
} from "@/lib/links/queries";

/**
 * The dashboard's reads and writes, against the real tables — and the one
 * property §7 cares about most: a link that is not yours does not exist.
 *
 * TWO OWNERS, because one owner proves nothing. Every assertion here is of the
 * form "Ana sees hers, Bo's is invisible to her" — which is the only way to
 * test an authorization filter. A suite with a single user passes whether the
 * `clerkUserId` is in the `where` or not.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZq${Date.now().toString(36)}`;

const ANA = `${run}_ana`;
const BO = `${run}_bo`;
const OWN_HOST = "tiny-url.vercel.app";

const ids: Record<string, string> = {};

describe.runIf(ENABLED)("the dashboard's queries", () => {
  beforeAll(async () => {
    const future = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const make = async (
      key: string,
      owner: string,
      extra: Record<string, unknown> = {},
    ) => {
      const row = await db.link.create({
        data: {
          slug: `${run}-${key}`,
          destinationUrl: `https://example.com/${key}`,
          clerkUserId: owner,
          ...extra,
        },
      });
      ids[key] = row.id;
      return row;
    };

    // Ana: one live, one paused, one expired, one titled for the search.
    const live = await make("live", ANA, { expiresAt: future });
    await make("paused", ANA, { isActive: false });
    await make("expired", ANA, { expiresAt: past });
    await make("titled", ANA, { title: "Quarterly report" });

    // Two clicks on Ana's live link, so the totals are not all zero.
    await db.click.createMany({
      data: [{ linkId: live.id }, { linkId: live.id }],
    });

    // Bo: one link Ana must never see.
    await make("bos", BO);
  });

  afterAll(async () => {
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it("lists only your links", async () => {
    const page = await listLinks(db, ANA);

    expect(page.links).toHaveLength(4);
    expect(page.totalLinks).toBe(4);
    expect(page.links.every((link) => link.clerkUserId === ANA)).toBe(true);
    // The one assertion that would fail without the filter.
    expect(page.links.map((link) => link.slug)).not.toContain(`${run}-bos`);
  });

  it("counts clicks per link, derived rather than stored", async () => {
    // §3: nothing stores `totalClicks`; it comes from `clicks`.
    const page = await listLinks(db, ANA);
    const live = page.links.find((link) => link.slug === `${run}-live`);
    const paused = page.links.find((link) => link.slug === `${run}-paused`);

    expect(live?.totalClicks).toBe(2);
    expect(paused?.totalClicks).toBe(0);
  });

  it("orders newest first, which §3's composite index exists to supply", async () => {
    const page = await listLinks(db, ANA);
    const dates = page.links.map((link) => link.createdAt);

    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("counts the chips over every link the search matches, not the page", async () => {
    /*
     * §7's reason for answering these on the server. `live` here is what
     * `linkStatus` calls live OR expiring — a link expiring in ninety days is
     * live today — and `ended` is its negation: paused or run out.
     */
    const page = await listLinks(db, ANA);

    expect(page.counts.all).toBe(4);
    expect(page.counts.live).toBe(2); // live (with a future expiry) and titled
    expect(page.counts.ended).toBe(2); // paused and expired
    expect(page.counts.live + page.counts.ended).toBe(page.counts.all);
  });

  it("filters by status without changing the counts", async () => {
    const ended = await listLinks(db, ANA, { status: "ended" });

    expect(ended.links.map((link) => link.slug).sort()).toEqual([
      `${run}-expired`,
      `${run}-paused`,
    ]);
    // The chips still describe the whole set, which is the point of them.
    expect(ended.counts.all).toBe(4);
  });

  it("searches title, slug and destination", async () => {
    expect(
      (await listLinks(db, ANA, { q: "Quarterly" })).links.map((l) => l.slug),
    ).toEqual([`${run}-titled`]);

    expect(
      (await listLinks(db, ANA, { q: "-paused" })).links.map((l) => l.slug),
    ).toEqual([`${run}-paused`]);

    expect(
      (await listLinks(db, ANA, { q: "example.com/expired" })).links.map(
        (l) => l.slug,
      ),
    ).toEqual([`${run}-expired`]);
  });

  it("treats % and _ as characters, not wildcards", async () => {
    /*
     * Prisma's `contains` becomes `ILIKE '%term%'` and does NOT escape the
     * term's own wildcards — safe from injection, not safe from `%`. Before
     * this, a search for `%` matched every link the owner had and the chip
     * counts agreed, so the box quietly behaved as "show me everything" for
     * one keystroke.
     */
    const all = await listLinks(db, ANA);
    expect(all.links.length).toBeGreaterThan(1);

    // `%` matches nothing, because no slug or destination contains one.
    const percent = await listLinks(db, ANA, { q: "%" });
    expect(percent.links).toHaveLength(0);
    expect(percent.counts.all).toBe(0);

    // `_` likewise: it is one character, not any character. The slugs here
    // use hyphens, so a single `_` matches none of them.
    expect((await listLinks(db, ANA, { q: "_" })).links).toHaveLength(0);

    // And an ordinary search still works, so the escaping did not break it.
    expect((await listLinks(db, ANA, { q: "Quarterly" })).links).toHaveLength(
      1,
    );
  });

  it("does not let a search reach another owner's links", async () => {
    // The filter and the search are ANDed, not ORed — a mistake that would
    // make the search box an enumeration tool.
    const page = await listLinks(db, ANA, { q: "bos" });
    expect(page.links).toHaveLength(0);
    expect(page.counts.all).toBe(0);
  });

  it("pages, with the counts unchanged across pages", async () => {
    const first = await listLinks(db, ANA, { pageSize: 2, page: 1 });
    const second = await listLinks(db, ANA, { pageSize: 2, page: 2 });

    expect(first.links).toHaveLength(2);
    expect(second.links).toHaveLength(2);
    expect(first.totalLinks).toBe(4);
    expect(second.counts).toEqual(first.counts);
    // No overlap, which an off-by-one in the offset would produce.
    const slugs = [...first.links, ...second.links].map((l) => l.slug);
    expect(new Set(slugs).size).toBe(4);
  });

  describe("a link that is not yours", () => {
    it("reads as 404, never 403", async () => {
      // §7: a 403 would confirm the id exists, which is all an enumeration
      // needs. 404 for both says nothing.
      const error = await getLink(db, ANA, ids.bos).catch(
        (caught: unknown) => caught,
      );

      expect(isApiError(error)).toBe(true);
      if (!isApiError(error)) return;
      expect(error.code).toBe("not-found");
      expect(error.status).toBe(404);
    });

    it("cannot be edited", async () => {
      const error = await updateLink(
        db,
        ANA,
        ids.bos,
        { isActive: false },
        OWN_HOST,
      ).catch((caught: unknown) => caught);

      expect(isApiError(error)).toBe(true);
      if (!isApiError(error)) return;
      expect(error.status).toBe(404);

      // And Bo's link is untouched, which is the assertion that matters: a
      // 404 that still wrote would be the worst of both.
      const bos = await db.link.findUnique({ where: { id: ids.bos } });
      expect(bos?.isActive).toBe(true);
    });

    it("cannot be deleted", async () => {
      const error = await deleteLink(db, ANA, ids.bos).catch(
        (caught: unknown) => caught,
      );

      expect(isApiError(error)).toBe(true);
      if (!isApiError(error)) return;
      expect(error.status).toBe(404);
      expect(await db.link.count({ where: { id: ids.bos } })).toBe(1);
    });
  });

  it("edits your own link and returns the updated resource", async () => {
    // §7: mutations return the updated resource, so the client reconciles its
    // cache without a second request.
    const updated = await updateLink(
      db,
      ANA,
      ids.titled,
      { destinationUrl: "https://example.com/moved", isActive: false },
      OWN_HOST,
    );

    expect(updated.destinationUrl).toBe("https://example.com/moved");
    expect(updated.isActive).toBe(false);
    // Unmentioned fields are left alone, not cleared.
    expect(updated.title).toBe("Quarterly report");
  });

  it("validates a changed destination the way creation does", async () => {
    const error = await updateLink(
      db,
      ANA,
      ids.titled,
      { destinationUrl: `https://${OWN_HOST}/loop` },
      OWN_HOST,
    ).catch((caught: unknown) => caught);

    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) return;
    expect(error.code).toBe("self-reference");
  });

  it("deletes your own link, its clicks, and its hold on the alias", async () => {
    // Step 7's objective, word for word. The cascade is §3's.
    const slug = `${run}-live`;
    const linkId = ids.live;
    expect(await db.click.count({ where: { linkId } })).toBe(2);

    await deleteLink(db, ANA, linkId);

    expect(await db.link.count({ where: { id: linkId } })).toBe(0);
    expect(await db.click.count({ where: { linkId } })).toBe(0);

    // The alias is claimable again, which is what "as though it never existed"
    // means in practice.
    const reclaimed = await db.link.create({
      data: { slug, destinationUrl: "https://example.com/again" },
    });
    expect(reclaimed.slug).toBe(slug);
  });
});

describe.runIf(!ENABLED)("the dashboard's queries", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

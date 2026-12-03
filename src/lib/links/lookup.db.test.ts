// @vitest-environment node

import "dotenv/config";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { enrichClick } from "@/lib/clicks/enrich";
import { db } from "@/lib/db/client";
import { findRedirectTarget, recordClick } from "@/lib/links/lookup";
import { decideRedirect } from "@/lib/redirect";

/**
 * The redirect's read and its write, against the real tables.
 *
 * Opt-in for the same reason as `service.db.test.ts`: the Supabase project is
 * shared with three other apps, so the default `pnpm check` writes nothing
 * anywhere. `pnpm test:db` sets the flag.
 *
 * WHAT THIS DOES NOT COVER. Step 5's acceptance includes "a click row exists
 * after each real redirect", and the row is written from Next's `after()`,
 * which only runs inside a request. Calling the route handler from a test
 * gives it no request scope, so the status and the `Location` are checkable
 * here and the `after()` write is not. It is verified against a running
 * server instead — measured: `ZZ5-live` and `ZZ5-future` recorded one click
 * each, `ZZ5-paused` and `ZZ5-expired` none, and previewing `ZZ5-live` left
 * its count at one. An automated version belongs in the deferred Playwright
 * specs, which drive a real server.
 *
 * What IS covered here is everything either side of that: the lookup returns
 * what the decision needs, the decision is right about real rows, and
 * `recordClick` writes a row the count can see.
 */

const ENABLED = process.env.TINY_URL_DB_WRITE_TESTS === "1";
const run = `ZZt${Date.now().toString(36)}`;

const slugs = {
  live: `${run}-live`,
  paused: `${run}-pausd`,
  expired: `${run}-exprd`,
};

describe.runIf(ENABLED)("the redirect's read and write", () => {
  let liveId = "";

  beforeAll(async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const live = await db.link.create({
      data: {
        slug: slugs.live,
        destinationUrl: "https://example.com/live?a=1",
        clerkUserId: null,
      },
    });
    liveId = live.id;

    await db.link.create({
      data: {
        slug: slugs.paused,
        destinationUrl: "https://example.com/paused",
        isActive: false,
        clerkUserId: null,
      },
    });
    await db.link.create({
      data: {
        slug: slugs.expired,
        destinationUrl: "https://example.com/expired",
        expiresAt: yesterday,
        clerkUserId: null,
      },
    });
  });

  afterAll(async () => {
    // The links go, and `ON DELETE CASCADE` takes their clicks — which is the
    // last assertion in this file, made by the next one running cleanly.
    await db.link.deleteMany({ where: { slug: { startsWith: run } } });
    await db.$disconnect();
  });

  it("reads back exactly the four columns the decision needs", async () => {
    const target = await findRedirectTarget(db, slugs.live);

    expect(target).toEqual({
      id: liveId,
      slug: slugs.live,
      destinationUrl: "https://example.com/live?a=1",
      isActive: true,
      expiresAt: null,
    });
  });

  it("answers null for a slug that is not there", async () => {
    expect(await findRedirectTarget(db, `${run}-nope`)).toBeNull();
  });

  it("answers null for the empty slug without asking the database", async () => {
    // `/+` produces it. An alias is 3 to 32 characters and a code is 6, so no
    // query could match — this is a guard, not an optimisation.
    expect(await findRedirectTarget(db, "")).toBeNull();
  });

  it("decides go, paused and expired correctly from real rows", async () => {
    const now = new Date();

    const live = await findRedirectTarget(db, slugs.live);
    expect(decideRedirect(live, now)).toMatchObject({ kind: "go" });

    const paused = await findRedirectTarget(db, slugs.paused);
    expect(decideRedirect(paused, now)).toMatchObject({ kind: "paused" });

    const expired = await findRedirectTarget(db, slugs.expired);
    expect(decideRedirect(expired, now)).toMatchObject({ kind: "expired" });
  });

  it("round-trips an expiry through timestamptz as the same instant", async () => {
    // The guards compare instants, so a column that loses precision or a zone
    // would move the moment a link dies. `timestamptz(3)` keeps milliseconds.
    const expiresAt = new Date("2027-03-04T05:06:07.008Z");
    const slug = `${run}-inst`;
    await db.link.create({
      data: { slug, destinationUrl: "https://example.com/i", expiresAt },
    });

    const target = await findRedirectTarget(db, slug);
    expect(target?.expiresAt).toBe("2027-03-04T05:06:07.008Z");
  });

  it("records a click the count can see", async () => {
    const before = await db.click.count({ where: { linkId: liveId } });

    await recordClick(db, liveId);

    expect(await db.click.count({ where: { linkId: liveId } })).toBe(
      before + 1,
    );
  });

  it("writes a bare row when the caller has no request to read", async () => {
    /*
     * Step 8 made `enrichment` an optional argument rather than a required
     * one, and this is the case that justifies it: a caller with no request —
     * a seed script, step 13's — writes link and timestamp, and every
     * enrichment column stays null rather than carrying a fabricated value.
     */
    await recordClick(db, liveId);
    const click = await db.click.findFirst({
      where: { linkId: liveId },
      orderBy: { ts: "desc" },
    });

    expect(click).not.toBeNull();
    expect(click?.ts).toBeInstanceOf(Date);
    expect(click).toMatchObject({
      country: null,
      referrerHost: null,
      deviceType: null,
      os: null,
      browser: null,
      ipHash: null,
    });
  });

  it("writes every enrichment column Postgres will accept", async () => {
    /*
     * Step 8's objective, against the real table. `enrich.test.ts` proves the
     * parse; this proves the six values SURVIVE THE INSERT — which is a
     * separate question, and the one that bites. `country` is `VarChar(2)`, so
     * a parse that let three characters through would throw here, inside the
     * redirect's silent `catch`, and the click would simply not exist.
     */
    const enrichment = enrichClick(
      new Headers({
        "x-vercel-ip-country": "gb",
        referer: "https://www.google.com/search?q=x",
        "user-agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
        "x-forwarded-for": "203.0.113.7, 198.51.100.1",
      }),
      "a".repeat(32),
    );

    /*
     * ITS OWN LINK, so the row is found by its link rather than by being the
     * newest. `ts` is `Timestamptz(3)` — millisecond precision — and the test
     * above writes an all-null row to the same link, so two inserts landing in
     * one millisecond made `orderBy: { ts: "desc" }` a coin toss between them.
     * A review caught that before it flaked.
     */
    const own = await db.link.create({
      data: { slug: `${run}-enrch`, destinationUrl: "https://example.com/e" },
    });
    await recordClick(db, own.id, enrichment);

    const click = await db.click.findFirst({ where: { linkId: own.id } });

    expect(click).toMatchObject({
      country: "GB",
      referrerHost: "google.com",
      deviceType: "mobile",
      os: "iOS",
      browser: "Safari",
    });
    // The hash is opaque by design, so the assertion is its shape and the fact
    // that it is there at all.
    expect(click?.ipHash).toMatch(/^[0-9a-f]{32}$/);
  });

  it("stores no raw address anywhere on the row", async () => {
    /*
     * §3: raw IPs are never stored. Checked against the whole row rather than
     * the one column, because the way this gets broken is a new column added
     * for debugging — not `ip_hash` changing.
     */
    const ip = "198.51.100.42";
    // Its own link, for the same reason as the test above.
    const own = await db.link.create({
      data: { slug: `${run}-noip`, destinationUrl: "https://example.com/n" },
    });
    await recordClick(
      db,
      own.id,
      enrichClick(new Headers({ "x-forwarded-for": ip }), "a".repeat(32)),
    );

    const click = await db.click.findFirst({ where: { linkId: own.id } });

    expect(JSON.stringify(click)).not.toContain(ip);
    expect(click?.ipHash).not.toBe(null);
  });

  it("takes a link's clicks with it when the link is deleted", async () => {
    // §3's cascade, and what makes an alias claimable again: delete removes
    // the row outright and nothing is left pointing at one nobody can see.
    const link = await db.link.create({
      data: { slug: `${run}-casc`, destinationUrl: "https://example.com/c" },
    });
    await recordClick(db, link.id);
    expect(await db.click.count({ where: { linkId: link.id } })).toBe(1);

    await db.link.delete({ where: { id: link.id } });

    expect(await db.click.count({ where: { linkId: link.id } })).toBe(0);
  });
});

describe.runIf(!ENABLED)("the redirect's read and write", () => {
  it("is skipped unless TINY_URL_DB_WRITE_TESTS=1 (use `pnpm test:db`)", () => {
    expect(ENABLED).toBe(false);
  });
});

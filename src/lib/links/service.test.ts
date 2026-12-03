import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { isApiError, isValidationError } from "@/lib/api/types";
import { memoryCounter, sequenceCounter } from "@/lib/links/counter";
import { allowAllDestinations } from "@/lib/links/safe-browsing";
import {
  ANONYMOUS_EXPIRY_DAYS,
  createLink,
  type CreateLinkDeps,
} from "@/lib/links/service";
import { codeForCounter } from "@/lib/slug";

/**
 * The create path, against a table in memory.
 *
 * A fake rather than the real database on purpose: `pnpm check` runs on every
 * commit and the Supabase project is shared with three other apps, so the
 * default test run writes nothing anywhere. The one test that does touch
 * Postgres is `service.db.test.ts`, behind an explicit opt-in.
 *
 * What the fake has to get right is the only thing these tests rest on: a
 * duplicate `slug` raises Prisma's `P2002`, because the create path treats
 * that violation as the authority and a fake that silently accepted duplicates
 * would make the retry untestable.
 */

const K = 2654435761n;
const OWN_HOST = "tiny-url.vercel.app";

type FakeDb = {
  db: PrismaClient;
  rows: { id: string; slug: string }[];
};

const fakeDb = (
  existing: string[] = [],
  /**
   * Slugs that `findUnique` reports as free and `create` then rejects — the
   * race the pre-check cannot close, which is the only way to reach the
   * violation handler for a custom alias.
   */
  raced: string[] = [],
): FakeDb => {
  const rows = existing.map((slug, index) => ({ id: `seed_${index}`, slug }));
  let nextId = 0;

  const db = {
    link: {
      findUnique: async ({ where }: { where: { slug: string } }) =>
        rows.find((row) => row.slug === where.slug) ?? null,

      create: async ({ data }: { data: Record<string, unknown> }) => {
        const slug = data.slug as string;
        if (rows.some((row) => row.slug === slug) || raced.includes(slug)) {
          // Shaped like Prisma's, because that is what the service reads.
          throw Object.assign(
            new Error("Unique constraint failed on the fields: (`slug`)"),
            { code: "P2002", meta: { target: ["slug"] } },
          );
        }

        nextId += 1;
        const row = {
          id: `lnk_${nextId}`,
          slug,
          destinationUrl: data.destinationUrl as string,
          title: (data.title ?? null) as string | null,
          clerkUserId: (data.clerkUserId ?? null) as string | null,
          isActive: true,
          expiresAt: (data.expiresAt ?? null) as Date | null,
          createdAt: new Date("2026-12-02T12:00:00.000Z"),
          updatedAt: new Date("2026-12-02T12:00:00.000Z"),
        };
        rows.push({ id: row.id, slug: row.slug });
        return row;
      },
    },
  } as unknown as PrismaClient;

  return { db, rows };
};

const deps = (
  overrides: Partial<CreateLinkDeps> & {
    taken?: string[];
    raced?: string[];
  } = {},
): CreateLinkDeps => {
  const { taken, raced, ...rest } = overrides;
  return {
    db: fakeDb(taken, raced).db,
    counter: memoryCounter(),
    scrambleKey: K,
    ownHost: OWN_HOST,
    now: () => new Date("2026-12-02T12:00:00.000Z"),
    ...rest,
  };
};

describe("createLink", () => {
  it("issues the code for the counter value it was handed", () => {
    // Pins the two halves together: whatever `INCR` returns, the slug stored
    // is that number scrambled. A create path that generated its slug some
    // other way would pass every other test in this file.
    return expect(
      createLink({ url: "https://example.com/a", clerkUserId: null }, deps()),
    ).resolves.toMatchObject({ slug: codeForCounter(1n, K) });
  });

  it("uses a custom alias as given, without consuming a counter value", async () => {
    const counter = memoryCounter();
    const link = await createLink(
      { url: "https://example.com/a", slug: "launch", clerkUserId: null },
      deps({ counter }),
    );

    expect(link.slug).toBe("launch");
    // The counter is untouched, so the next generated link gets 1 — an alias
    // must not spend a number, or the codes develop gaps for no reason.
    expect(await counter.next()).toBe(1n);
  });

  it("refuses a taken alias rather than generating one instead", async () => {
    // §4: a reserved or taken alias returns 409 with a clear message, never a
    // silently generated slug — the user asked for a specific address.
    const error = await createLink(
      { url: "https://example.com/a", slug: "launch", clerkUserId: null },
      deps({ taken: ["launch"] }),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues).toEqual([
      expect.objectContaining({ field: "slug", code: "alias-taken" }),
    ]);
    expect(error.status).toBe(409);
  });

  it("answers alias-taken when the alias is claimed between the check and the insert", async () => {
    /*
     * §4 is right that a pre-check is "a race, not a check", and this is the
     * race: `findUnique` says the alias is free, and by the time the insert
     * runs it is not. The unique constraint is what actually decides, and the
     * caller must see the same `alias-taken` either way rather than a 500.
     *
     * Written because a mutation found it untested: removing the handler for
     * this case left all fourteen other tests passing, since the pre-check
     * throws first in every one of them.
     */
    const error = await createLink(
      { url: "https://example.com/a", slug: "launch", clerkUserId: null },
      deps({ raced: ["launch"] }),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues).toEqual([
      expect.objectContaining({ field: "slug", code: "alias-taken" }),
    ]);
    expect(error.status).toBe(409);
  });

  it("reports a taken alias in the same pass as a bad address", async () => {
    // §7: a failed write answers with every field that failed, not the first.
    // The design's create screen draws both at once, and before this the
    // alias check ran after the throw and was never reached.
    const error = await createLink(
      { url: "not-a-url", slug: "launch", clerkUserId: null },
      deps({ taken: ["launch"] }),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues.map((issue) => issue.field).sort()).toEqual([
      "slug",
      "url",
    ]);
  });

  it("takes the next counter value when a generated code is already taken", async () => {
    // §4 calls this expected rather than rare: aliases span all of base62, so
    // a growing counter eventually generates one someone claimed. The taken
    // value is consumed and the create succeeds, which is what "a gap in the
    // sequence costs nothing" means in practice.
    const collides = codeForCounter(1n, K);
    const link = await createLink(
      { url: "https://example.com/a", clerkUserId: null },
      deps({ taken: [collides] }),
    );

    expect(link.slug).toBe(codeForCounter(2n, K));
  });

  it("survives a counter that reissued numbers after a failover", async () => {
    // The other case §4 names: the store lost its latest value and hands back
    // 1 and 2, which are already in the table. Two attempts collide and the
    // third lands — so this is also the test that proves the cap is 3 and not
    // 2. `sequenceCounter` throws if a fourth is asked for.
    const taken = [codeForCounter(1n, K), codeForCounter(2n, K)];

    const link = await createLink(
      { url: "https://example.com/a", clerkUserId: null },
      deps({ taken, counter: sequenceCounter([1n, 2n, 3n]) }),
    );

    expect(link.slug).toBe(codeForCounter(3n, K));
  });

  it("gives up after three attempts rather than looping forever", async () => {
    // A counter stuck on one value. §4 caps the attempts: a create that hangs
    // is worse than one that reports, and the bijection means repeated
    // collisions can only mean the counter is broken.
    const stuck = { next: async () => 1n };
    const error = await createLink(
      { url: "https://example.com/a", clerkUserId: null },
      deps({ taken: [codeForCounter(1n, K)], counter: stuck }),
    ).catch((caught: unknown) => caught);

    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) return;
    expect(error.code).toBe("unavailable");
    expect(error.status).toBe(503);
  });

  it("gives an anonymous link a 30-day end date it did not ask for", async () => {
    // §3: `expires_at` is nullable, but in practice only an owned link carries
    // a null. An ownerless link with no end date would outlive the sweep that
    // is supposed to collect it.
    const link = await createLink(
      { url: "https://example.com/a", clerkUserId: null },
      deps(),
    );

    expect(link.expiresAt).toBe("2027-01-01T12:00:00.000Z");
  });

  it("leaves an owned link with no end date when none was given", async () => {
    // The plan's capability list: signing in is what buys a link that never
    // stops.
    const link = await createLink(
      { url: "https://example.com/a", clerkUserId: "user_abc" },
      deps(),
    );

    expect(link.expiresAt).toBeNull();
    expect(link.clerkUserId).toBe("user_abc");
  });

  it("refuses an anonymous expiry past the 30-day ceiling, rather than clamping it", async () => {
    // §8 calls the ceiling the only layer limiting damage from abuse nobody
    // noticed. Reported, not clamped: the forms' contract is that a value the
    // server will not honour comes back as that field's own failure.
    const error = await createLink(
      {
        url: "https://example.com/a",
        expiresAt: "2099-01-01T00:00:00.000Z",
        clerkUserId: null,
      },
      deps(),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues).toEqual([
      expect.objectContaining({ field: "expiresAt", code: "invalid-expiry" }),
    ]);
    expect(error.message).toContain(`${ANONYMOUS_EXPIRY_DAYS} days`);
  });

  it("judges a past expiry against the injected clock, not the wall clock", async () => {
    /*
     * One create, one instant. The 30-day ceiling was reading `deps.now` and
     * the past-expiry rule was reading the real clock — two clocks in one
     * validation pass, which is both wrong and a time bomb: the database
     * test named an expiry of 2027-01-01 and would have started failing on
     * that date, years after anyone would connect the two.
     *
     * THE CLOCK HERE IS IN THE PAST ON PURPOSE. A clock near today proves
     * nothing — both the injected and the real one agree that a date three
     * days out is in the future, and the first version of this test passed
     * with the bug still in place. Standing in 2020 and naming a 2020 expiry
     * is accepted only if the injected clock is the one being consulted; the
     * wall clock would call it long past and refuse.
     */
    const link = await createLink(
      {
        url: "https://example.com/a",
        expiresAt: "2020-01-05T00:00:00.000Z",
        clerkUserId: "user_abc",
      },
      deps({ now: () => new Date("2020-01-01T12:00:00.000Z") }),
    );

    expect(link.expiresAt).toBe("2020-01-05T00:00:00.000Z");
  });

  it("refuses an expiry the injected clock has already passed", async () => {
    // The other half: the rule still applies, it just applies to the clock it
    // was given. Without this, "uses the injected clock" could be satisfied by
    // dropping the check entirely.
    // And in the future, for the same reason: the wall clock would call a
    // 2029 date perfectly valid, so a refusal here can only come from the
    // clock this create was handed.
    const error = await createLink(
      {
        url: "https://example.com/a",
        expiresAt: "2029-12-31T00:00:00.000Z",
        clerkUserId: "user_abc",
      },
      deps({ now: () => new Date("2030-01-01T12:00:00.000Z") }),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues[0]).toMatchObject({
      field: "expiresAt",
      code: "invalid-expiry",
    });
  });

  it("lets an owner name an expiry far in the future", async () => {
    const link = await createLink(
      {
        url: "https://example.com/a",
        expiresAt: "2099-01-01T00:00:00.000Z",
        clerkUserId: "user_abc",
      },
      deps(),
    );

    expect(link.expiresAt).toBe("2099-01-01T00:00:00.000Z");
  });

  it("reports a flagged destination alongside the other failures", async () => {
    /*
     * §7: a failed write answers with every field that failed. §8's Safe
     * Browsing verdict is part of that pass, not a second round trip — the
     * design's create screen draws a bad alias and a flagged destination
     * together, and a check run after validation threw would be a resubmit
     * later.
     */
    const error = await createLink(
      { url: "https://evil.example/login", slug: "ab", clerkUserId: null },
      {
        ...deps(),
        safeBrowsing: {
          check: async () => ({
            field: "url" as const,
            code: "unsafe-destination" as const,
            message: "flagged",
          }),
        },
      },
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues.map((issue) => issue.code).sort()).toEqual([
      "invalid-alias",
      "unsafe-destination",
    ]);
  });

  it("does not ask about a destination that did not parse", async () => {
    // Nothing to look up, and sending Google a string that is not a URL spends
    // a request to be told so.
    const check = vi.fn(async () => null);
    await createLink(
      { url: "not-a-url", clerkUserId: null },
      { ...deps(), safeBrowsing: { check } },
    ).catch(() => undefined);

    expect(check).not.toHaveBeenCalled();
  });

  it("creates the link when Safe Browsing has nothing against it", async () => {
    // Including when it could not ask at all: §8 fails open, so this caller
    // cannot tell "clean" from "unreachable" — by design.
    const link = await createLink(
      { url: "https://example.com/fine", clerkUserId: null },
      { ...deps(), safeBrowsing: allowAllDestinations() },
    );

    expect(link.slug).toBe(codeForCounter(1n, K));
  });

  it("refuses a destination pointing back at this site", async () => {
    // §4's redirect loop. The host comes from deps rather than a constant, so
    // a preview deployment checks itself and not production.
    const error = await createLink(
      { url: `https://${OWN_HOST}/Xk3pQ9a`, clerkUserId: null },
      deps(),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues[0]).toMatchObject({
      field: "url",
      code: "self-reference",
    });
  });

  it("refuses a reserved alias before it can shadow a real route", async () => {
    // The reserved-word denylist is what stops someone claiming `/api` or
    // `/dashboard`. The plan puts it in this step for exactly that reason.
    const error = await createLink(
      { url: "https://example.com/a", slug: "dashboard", clerkUserId: null },
      deps(),
    ).catch((caught: unknown) => caught);

    expect(isValidationError(error)).toBe(true);
    if (!isValidationError(error)) return;
    expect(error.issues[0]).toMatchObject({
      field: "slug",
      code: "alias-reserved",
    });
    expect(error.status).toBe(409);
  });

  it("stores the trimmed alias, not what arrived", async () => {
    // The rules were applied to the trimmed value, so storing the raw one
    // would keep whitespace nothing validated.
    const link = await createLink(
      { url: "https://example.com/a", slug: "  launch  ", clerkUserId: null },
      deps(),
    );

    expect(link.slug).toBe("launch");
  });
});

/**
 * What a short link does when someone opens it. ARCHITECTURE §5.
 *
 * THE DECISION IS SEPARATED FROM THE LOOKUP AND FROM THE RESPONSE, for one
 * reason named in §5: step 11 adds a second caller at the edge, reading the
 * same link out of Redis instead of Postgres, and "two copies of this logic
 * would drift apart". So this module answers *what should happen* given a
 * link, and knows nothing about Prisma, Redis, or `Response`.
 *
 * That also makes every branch below a plain function call in a test, rather
 * than something reachable only by standing up a request.
 */

/** Just enough of a link to decide. Both runtimes can produce this. */
export type RedirectTarget = {
  id: string;
  slug: string;
  destinationUrl: string;
  isActive: boolean;
  /** An ISO instant, or null for a link that never stops. */
  expiresAt: string | null;
};

/**
 * §5 splits 410 from 404 deliberately, and the distinction is about what the
 * recipient is being told:
 *
 *   - `go`      — 302 to the destination. Never 301: a 301 is cached by the
 *                 browser permanently, so the second visit never reaches us.
 *                 We would lose the ability to change where the link points,
 *                 the ability to expire it, and the click. Two of those three
 *                 are capabilities in this project's scope.
 *   - `paused`  — 410. Existed, switched off by its owner, may come back.
 *   - `expired` — 410. Existed, ran past its end date.
 *   - `missing` — 404. Hard-deleted or never existed. §3's rule: a deleted
 *                 slug reads as though it never was, because there is no
 *                 longer an owner who could have turned it off.
 */
export type RedirectDecision =
  | { kind: "go"; target: RedirectTarget }
  | { kind: "paused"; slug: string }
  | { kind: "expired"; slug: string; expiresAt: string }
  | { kind: "missing" };

/**
 * The guards, in the order they are asked.
 *
 * PAUSED IS CHECKED BEFORE EXPIRED, and the order is visible to the recipient:
 * a link that is both switched off and past its date reads as paused. That is
 * the more useful of the two answers — the owner did something deliberate and
 * can undo it, where a date passing is nobody's decision. The design draws
 * them as separate screens (`ux-21-paused-410` and `ux-19-ended-by-date-410`),
 * so which one wins is a product choice rather than an implementation detail.
 */
export const decideRedirect = (
  link: RedirectTarget | null,
  now: Date,
): RedirectDecision => {
  if (link === null) return { kind: "missing" };

  if (!link.isActive) return { kind: "paused", slug: link.slug };

  if (link.expiresAt !== null) {
    const ends = new Date(link.expiresAt);
    // `<=`, not `<`: an expiry is the instant the link stops, so the instant
    // itself is already over. A link expiring at midnight is dead at midnight,
    // not one millisecond later.
    if (ends.getTime() <= now.getTime()) {
      return { kind: "expired", slug: link.slug, expiresAt: link.expiresAt };
    }
  }

  return { kind: "go", target: link };
};

/**
 * The `+` suffix §5's capability list defines: *"Recipient can preview where a
 * link goes before following it, by appending `+` to the URL."*
 *
 * A short link is opaque — nothing in `tiny-url.vercel.app/launch` says where
 * it goes, and this project checks the destination against Safe Browsing only
 * when the link is CREATED. A destination can be edited afterwards, or rot
 * into something hostile, and nothing re-checks it. The suffix is the
 * recipient's only way to look before stepping.
 *
 * Returned as a pair rather than mutated in place so the caller cannot forget
 * to strip it: there is one slug to look up either way.
 */
export const readSlug = (raw: string): { slug: string; preview: boolean } => {
  // One trailing `+` only. `launch++` is not a slug with two suffixes, it is
  // a request for a slug that cannot exist — `+` is outside the alias charset
  // — so it falls through to a 404 rather than previewing `launch+`.
  if (raw.endsWith("+")) {
    return { slug: raw.slice(0, -1), preview: true };
  }
  return { slug: raw, preview: false };
};

/**
 * Whether this path could name a link at all.
 *
 * §5 asks the edge to "skip reserved prefixes (/api, /dashboard, /_next)";
 * this is the same idea one level down, and it earns its place for a reason
 * the design does not mention. `app/[slug]/route.ts` matches EVERY single
 * segment at the root, so a browser asking for `/favicon.ico` was costing a
 * database query and an internal page fetch — measured, on every page load —
 * for a path that cannot possibly be a slug.
 *
 * The shape is the one `validate.ts` enforces on an alias, which generated
 * codes also satisfy: 3 to 32 of letters, digits, hyphen, underscore. A dot,
 * a slash or an empty string cannot be a link here, so there is no reason to
 * ask the database whether it is one.
 *
 * It is the cheapest guard on the hot path, and the hot path is the one place
 * an unauthenticated stranger can spend our database for free.
 */
export const couldBeSlug = (slug: string): boolean =>
  /^[A-Za-z0-9_-]{3,32}$/.test(slug);

/*
 * THERE IS NO `countsAsClick` PREDICATE, and that is deliberate after one was
 * written and deleted.
 *
 * "A preview is not a click" is enforced structurally in both callers: the
 * route handler's preview branch returns before the lookup, and the preview
 * page simply never writes. A predicate stating the same rule had no caller —
 * the route re-implemented it by its shape — which is exactly the drift this
 * module's header says it exists to prevent, one level up.
 *
 * Step 11's edge caller will have both paths in one function and may want it
 * back. It belongs here when it has a caller, not before.
 */

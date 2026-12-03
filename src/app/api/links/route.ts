import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { ApiError } from "@/lib/api/types";
import { errorResponse } from "@/lib/api/error-response";
import { isSameOrigin } from "@/lib/api/same-origin";
import { requireViewer, viewerId } from "@/lib/auth/viewer";
import { listLinks } from "@/lib/links/queries";
import { db } from "@/lib/db/client";
import { ownHost, scrambleKey } from "@/lib/links/config";
import { upstashCounter } from "@/lib/links/counter";
import { upstashLimits } from "@/lib/links/limits";
import { qrSvgFor } from "@/lib/links/qr";
import { googleSafeBrowsing } from "@/lib/links/safe-browsing";
import { createLink } from "@/lib/links/service";
import { TITLE_MAX_LENGTH } from "@/lib/api/types";

/**
 * `POST /api/links` — the public create path. ARCHITECTURE §7, §8.
 *
 * UNAUTHENTICATED ON PURPOSE, and §7 says it must stay that way: anonymous
 * creation is the product, and the plan's capability list has a creator
 * shortening a URL without signing in. A session only buys the dashboard.
 *
 * NO CSRF CHECK, also deliberate and also §7's reasoning: an attacker forging
 * this request gains only what they could get by visiting the homepage
 * themselves. `PATCH` and `DELETE` are the ones that need it, because there a
 * forged request acts on someone else's links.
 *
 * THE ORDER OF THE DEFENCES IS THE POINT, and the first version had it
 * backwards in a way that turned a defence into a weapon:
 *
 *   1. the per-IP window — FIRST, because it is the only layer that bounds
 *      what one caller can spend. Everything after it is protected by it.
 *   2. Zod — free, and nothing expensive should run on a body that is not one.
 *   3. the global daily cap — READ, not incremented. §8's circuit breaker.
 *   4. `createLink`, which validates, asks Safe Browsing, takes a counter
 *      value and writes.
 *   5. then the cap is incremented, because a *create* is what it counts.
 *
 * Putting the cap first and incrementing it there — which is what "cheapest
 * check answers earliest" argued for — let any single address end link
 * creation app-wide for the rest of the UTC day with 2 001 malformed POSTs,
 * since a rejected request still spent the budget. §8 calls that layer a
 * circuit breaker against abuse, not a lever for it.
 *
 * A refused request now costs at most two Redis round trips: no Safe Browsing
 * lookup, no counter value, no database row, and none of anyone else's
 * allowance.
 */

/**
 * The body §7 documents: `{ url, slug?, expiresAt? }`, plus the title the
 * homepage sends when there is a session.
 *
 * ZOD IS THE SHAPE CHECK, NOT THE RULES. Whether a URL is private, whether an
 * alias is reserved, whether an expiry is in the past — all of that lives in
 * `validate.ts` and is reported per field with every other failure, which is
 * §7's requirement. Zod's job is to stop a body that is not a body before any
 * of it runs, so this is deliberately loose: `url` is a string here and a URL
 * in the validator.
 */
const CreateBody = z.object({
  url: z.string().max(2048),
  slug: z.string().max(64).optional(),
  title: z
    .string()
    .max(TITLE_MAX_LENGTH * 4)
    .nullish(),
  expiresAt: z.string().max(64).nullish(),
});

/**
 * The caller's address, for the per-IP window.
 *
 * `x-forwarded-for` IS THE CLIENT'S CLAIM unless something trustworthy
 * rewrote it, and on Vercel something does: the proxy sets it, and the leftmost
 * entry is the real peer. Read directly from a socket, this header would be
 * attacker-controlled and the whole per-IP layer would be bypassable by
 * sending a new one each time.
 *
 * A request with no address at all is counted under one shared bucket rather
 * than waved through. That is the conservative direction: the alternative is
 * that stripping a header buys unlimited creates.
 */
const addressOf = (request: NextRequest): string => {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "unknown";
};

export const POST = async (request: NextRequest) => {
  try {
    const limits = upstashLimits();

    /*
     * §7: "A session is read if one exists, only to decide whether
     * `clerk_user_id` is set and whether `expiresAt` defaults to 30 days."
     *
     * NULL IS AN ORDINARY ANSWER HERE, not a failure. Anonymous creation is
     * the product and this route must stay open — so the session changes what
     * the link becomes, never whether it is allowed. It also picks the
     * allowance: §8 gives a session 10 creates a minute against 5.
     */
    /*
     * THE SESSION ONLY COUNTS FROM OUR OWN PAGES. A cross-origin create still
     * works — §7 requires it, anonymous creation is the product — but it makes
     * an ANONYMOUS link, because the alternative is a forged request writing a
     * row into the victim's account with no expiry. See `same-origin.ts`:
     * `text/plain` dodges the CORS preflight and `request.json()` parses it
     * anyway, so this is reachable from any page an owner visits.
     *
     * Before step 7 every create was ownerless and §7's "gains only what they
     * could get themselves" held. Stamping an owner is what broke it.
     */
    const ours = isSameOrigin(request);
    const clerkUserId = ours ? await viewerId() : null;
    const authenticated = clerkUserId !== null;

    // The per-IP window first: it is the only layer that bounds what ONE
    // caller can spend, so everything after it is protected by it.
    await limits.checkAddress(addressOf(request), authenticated);

    const body: unknown = await request.json().catch(() => null);
    const parsed = CreateBody.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        "invalid-url",
        "That request didn’t look like a link to shorten.",
      );
    }

    // §8's circuit breaker, read rather than spent: a request that gets this
    // far is well-formed and from an address still inside its own allowance.
    await limits.checkGlobal();

    const link = await createLink(
      {
        url: parsed.data.url,
        slug: parsed.data.slug,
        title: parsed.data.title ?? null,
        expiresAt: parsed.data.expiresAt ?? null,
        clerkUserId,
      },
      {
        db,
        counter: upstashCounter(),
        scrambleKey: scrambleKey(),
        ownHost: ownHost(),
        safeBrowsing: googleSafeBrowsing({
          onError: (error) =>
            console.warn("Safe Browsing did not answer:", error),
        }),
      },
    );

    /*
     * The short URL is built from THIS REQUEST'S OWN ORIGIN, not from
     * `ownHost()` and a hardcoded scheme. The first version did the latter and
     * handed back `https://localhost:3101/465wR7` in development — a scheme
     * the dev server does not speak, so the link it just issued did not work
     * and the QR code encoded the same mistake.
     *
     * `nextUrl.origin` is right in every environment: http in development,
     * https on Vercel, and the forwarded host rather than the internal one
     * behind the proxy. `ownHost()` stays what it is for — the self-reference
     * check in §4, which is about the deployment's identity rather than about
     * whichever address this particular request arrived on.
     */
    // Counted here, after the row exists, so §8's cap bounds total CREATES as
    // it says rather than total attempts.
    await limits.recordCreate();

    const shortUrl = `${request.nextUrl.origin}/${link.slug}`;

    return NextResponse.json(
      {
        slug: link.slug,
        shortUrl,
        // Generated here so `qrcode` never reaches the browser: the picture
        // cannot change once the link exists.
        qrSvg: await qrSvgFor(shortUrl),
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error, "POST /api/links");
  }
};

/**
 * `GET /api/links?page=&q=&status=` — the dashboard's list. §7: session
 * required.
 *
 * Offset pagination, which §7 chose over cursor because at N4's ten thousand
 * links per account it holds and cursor pagination buys nothing for one user.
 * `page`, `q` and `status` come from the URL rather than component state, so a
 * filtered page 2 survives a refresh and the back button.
 *
 * The response carries the chip counts alongside the rows, because they cover
 * every link the search matches rather than the page on screen — which is the
 * whole reason this is answered here and not in the browser.
 */
export const GET = async (request: NextRequest) => {
  try {
    const clerkUserId = await requireViewer();

    const params = request.nextUrl.searchParams;
    const page = ListQuery.parse({
      page: params.get("page") ?? undefined,
      q: params.get("q") ?? undefined,
      status: params.get("status") ?? undefined,
    });

    return NextResponse.json(
      await listLinks(db, clerkUserId, {
        page: page.page,
        q: page.q,
        status: page.status,
      }),
    );
  } catch (error) {
    return errorResponse(error, "GET /api/links");
  }
};

/**
 * The query string, read rather than trusted.
 *
 * Everything here arrived in a URL a stranger could have written, and two of
 * the three reach SQL. A `page` of `-1` or `1e9` is not a failure worth
 * reporting — the list simply starts at the first page — so these coerce
 * rather than refuse, which is the opposite of the create body's shape check.
 */
const ListQuery = z.object({
  page: z.coerce.number().int().positive().catch(1),
  /*
   * TRUNCATED, NOT DISCARDED. `.max(200).catch("")` turned a 201-character
   * search into an empty one — which is not "no matches", it is "show me
   * everything", the opposite of what anyone typing that long a string meant.
   * The cap exists so the term reaching `ILIKE` is bounded, and slicing keeps
   * both the bound and the intent.
   */
  q: z
    .string()
    .catch("")
    .transform((value) => value.slice(0, 200)),
  status: z.enum(["all", "live", "ended"]).catch("all"),
});

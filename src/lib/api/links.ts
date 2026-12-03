/**
 * The only module the client uses to reach the API. ARCHITECTURE §9.
 *
 * Today every function delegates to the in-memory mock. Each later step
 * replaces one of these bodies with a real `fetch` against the route in §7,
 * and that step is not done while its mock call survives. The signatures are
 * the contract both sides are held to, so they do not change at the swap.
 */

import {
  mockDeleteLink,
  mockGetLink,
  mockGetStats,
  mockListLinks,
  mockUpdateLink,
} from "@/lib/api/mock";
import { ApiError } from "@/lib/api/types";
import { fromWireError } from "@/lib/api/wire";
import type {
  CreateLinkInput,
  CreateLinkResult,
  Link,
  LinkPage,
  LinkQuery,
  LinkRange,
  Stats,
  UpdateLinkInput,
} from "@/lib/api/types";

/**
 * `POST /api/links` — no session required; anonymous creation is the product.
 *
 * THE FIRST OF THESE TO BECOME REAL. Everything below still answers from the
 * mock, which is the point of this module: one function changed and no screen
 * knew. `mockCreateLink` is now unused by the app and kept only because
 * `mock.ts`'s own tests still exercise it — step 7 removes the next one.
 *
 * The errors are rebuilt into the same `ApiError` and `ValidationError` the
 * mock used to throw, so every screen written in step 2 reads `error.issues`
 * and `error.code` exactly as before.
 */
export const createLink = async (
  input: CreateLinkInput,
): Promise<CreateLinkResult> => {
  const response = await fetch("/api/links", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });

  // Read once: a body can only be consumed once, and the error path needs it
  // too. `null` for a response that is not JSON at all — a proxy's error page,
  // say — which `fromWireError` then turns into a plain `unavailable`.
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) throw fromWireError(body, response.status);

  /*
   * A 2xx whose body is not the documented shape is not a success. Cast
   * straight through, `null` became a `CreateLinkResult` and the form cleared
   * the address field and showed the sample card as though the link had been
   * made — the worst available outcome, because the user then believes they
   * have a link. A proxy or a captive portal answering 200 with HTML is the
   * realistic way to get here.
   */
  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as CreateLinkResult).shortUrl !== "string"
  ) {
    throw new ApiError(
      "unavailable",
      "That didn’t go through. Try again in a minute.",
    );
  }

  return body as CreateLinkResult;
};

/** `GET /api/links?page=&sort=&q=&status=` — session required. */
export const listLinks = (query?: LinkQuery): Promise<LinkPage> =>
  mockListLinks(query);

/** `GET /api/links/:id` — session required. 404 when it is not yours, never 403. */
export const getLink = (id: string): Promise<Link> => mockGetLink(id);

/** `PATCH /api/links/:id` — session required, and rejects a cross-origin request. */
export const updateLink = (id: string, input: UpdateLinkInput): Promise<Link> =>
  mockUpdateLink(id, input);

/** `DELETE /api/links/:id` — session required. Hard delete; the alias frees up. */
export const deleteLink = (id: string): Promise<void> => mockDeleteLink(id);

/** `GET /api/links/:id/stats?range=` — session required. */
export const getStats = (id: string, range: LinkRange): Promise<Stats> =>
  mockGetStats(id, range);

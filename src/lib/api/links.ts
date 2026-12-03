/**
 * The only module the client uses to reach the API. ARCHITECTURE §9.
 *
 * Today every function delegates to the in-memory mock. Each later step
 * replaces one of these bodies with a real `fetch` against the route in §7,
 * and that step is not done while its mock call survives. The signatures are
 * the contract both sides are held to, so they do not change at the swap.
 */

import { mockGetStats } from "@/lib/api/mock";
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
  return request<CreateLinkResult>("/api/links", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
};

/** `GET /api/links?page=&q=&status=` — session required. */
export const listLinks = async (query: LinkQuery = {}): Promise<LinkPage> => {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.q !== undefined && query.q !== "") params.set("q", query.q);
  if (query.status !== undefined && query.status !== "all") {
    params.set("status", query.status);
  }

  const search = params.toString();
  return request<LinkPage>(`/api/links${search === "" ? "" : `?${search}`}`);
};

/** `GET /api/links/:id` — session required. 404 when it is not yours, never 403. */
export const getLink = (id: string): Promise<Link> =>
  request<Link>(`/api/links/${encodeURIComponent(id)}`);

/** `PATCH /api/links/:id` — session required, and rejects a cross-origin request. */
export const updateLink = (id: string, input: UpdateLinkInput): Promise<Link> =>
  request<Link>(`/api/links/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });

/** `DELETE /api/links/:id` — session required. Hard delete; the alias frees up. */
export const deleteLink = async (id: string): Promise<void> => {
  await request<void>(`/api/links/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
};

/**
 * One fetch, one error shape.
 *
 * Every function above answers the same way on failure — the `ApiError` and
 * `ValidationError` the screens have read since step 2 — so the reading and
 * rebuilding lives here once rather than five times. A 204 has no body and is
 * not an error, which is why the parse is attempted rather than required.
 */
const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, init);

  // Read once: a body can only be consumed once and the error path needs it
  // too. `null` for anything that is not JSON — a proxy's error page, or a
  // 204, which has no body by definition.
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) throw fromWireError(body, response.status);

  /*
   * A 2xx WHOSE BODY IS NOT JSON IS NOT A SUCCESS, and this guard lives here
   * rather than in one caller. It was written for `createLink` alone, where
   * `null as CreateLinkResult` made the form clear the address and show the
   * sample card as though a link had been made. The other four had the same
   * hole with a worse ending — `null as LinkPage` reaches the list and crashes
   * on `page.totalLinks`.
   *
   * 204 is the exception and is why this checks the STATUS rather than just
   * the body: `deleteLink` has nothing to return, and `null` is the right
   * answer there.
   */
  if (response.status !== 204 && (typeof body !== "object" || body === null)) {
    throw new ApiError(
      "unavailable",
      "That didn’t go through. Try again in a minute.",
    );
  }

  return body as T;
};

/** `GET /api/links/:id/stats?range=` — session required. */
export const getStats = (id: string, range: LinkRange): Promise<Stats> =>
  mockGetStats(id, range);

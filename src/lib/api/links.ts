/**
 * The only module the client uses to reach the API. ARCHITECTURE §9.
 *
 * Today every function delegates to the in-memory mock. Each later step
 * replaces one of these bodies with a real `fetch` against the route in §7,
 * and that step is not done while its mock call survives. The signatures are
 * the contract both sides are held to, so they do not change at the swap.
 */

import {
  mockCreateLink,
  mockDeleteLink,
  mockGetLink,
  mockGetStats,
  mockListLinks,
  mockUpdateLink,
} from "@/lib/api/mock";
import type {
  CreateLinkInput,
  CreateLinkResult,
  Link,
  LinkPage,
  LinkRange,
  Stats,
  UpdateLinkInput,
} from "@/lib/api/types";

/** `POST /api/links` — no session required; anonymous creation is the product. */
export const createLink = (input: CreateLinkInput): Promise<CreateLinkResult> =>
  mockCreateLink(input);

/** `GET /api/links?page=&sort=` — session required. */
export const listLinks = (
  page?: number,
  pageSize?: number,
): Promise<LinkPage> => mockListLinks(page, pageSize);

/** Part of the list response in the real API; its own call while the mock stands in. */
export const getLink = (id: string): Promise<Link> => mockGetLink(id);

/** `PATCH /api/links/:id` — session required, and rejects a cross-origin request. */
export const updateLink = (id: string, input: UpdateLinkInput): Promise<Link> =>
  mockUpdateLink(id, input);

/** `DELETE /api/links/:id` — session required. Hard delete; the alias frees up. */
export const deleteLink = (id: string): Promise<void> => mockDeleteLink(id);

/** `GET /api/links/:id/stats?range=` — session required. */
export const getStats = (id: string, range: LinkRange): Promise<Stats> =>
  mockGetStats(id, range);

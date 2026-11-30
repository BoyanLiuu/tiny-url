/**
 * A link's state as the screens show it, derived from `is_active` and
 * `expires_at`. Nothing stores this — ARCHITECTURE §3 has those two columns
 * and no third, so a status column would be a second copy of the same fact.
 */

import type { Link } from "@/lib/api/types";

export type LinkStatus = "live" | "expiring" | "expired" | "paused";

/** Inside this window, a link is shown as expiring rather than simply live. */
export const EXPIRING_SOON_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export const linkStatus = (link: Link, now = new Date()): LinkStatus => {
  const expiry = link.expiresAt === null ? null : new Date(link.expiresAt);

  // Expiry outranks the off switch: a paused link that has also run out reads
  // as expired, because turning it back on would not revive it.
  if (expiry !== null && expiry.getTime() <= now.getTime()) return "expired";
  if (!link.isActive) return "paused";
  if (
    expiry !== null &&
    expiry.getTime() - now.getTime() <= EXPIRING_SOON_DAYS * DAY_MS
  ) {
    return "expiring";
  }
  return "live";
};

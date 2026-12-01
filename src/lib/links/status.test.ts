import { describe, expect, it } from "vitest";

import { EXPIRING_SOON_DAYS, linkStatus } from "@/lib/links/status";
import type { Link } from "@/lib/api/types";

const NOW = new Date("2026-11-30T12:00:00.000Z");

const DAY_MS = 24 * 60 * 60 * 1000;

const linkWith = (overrides: Partial<Link>): Link => ({
  id: "lnk_1",
  slug: "Xk3pQ9a",
  destinationUrl: "https://example.com/a",
  title: null,
  clerkUserId: "user_mock_owner",
  isActive: true,
  expiresAt: null,
  createdAt: NOW.toISOString(),
  totalClicks: 0,
  ...overrides,
});

const inDays = (days: number) =>
  new Date(NOW.getTime() + days * DAY_MS).toISOString();

describe("linkStatus", () => {
  it("is live for an active link with no end date", () => {
    expect(linkStatus(linkWith({}), NOW)).toBe("live");
  });

  it("is live when the expiry is beyond the warning window", () => {
    const link = linkWith({ expiresAt: inDays(EXPIRING_SOON_DAYS + 1) });
    expect(linkStatus(link, NOW)).toBe("live");
  });

  it("is expiring inside the warning window", () => {
    const link = linkWith({ expiresAt: inDays(EXPIRING_SOON_DAYS - 1) });
    expect(linkStatus(link, NOW)).toBe("expiring");
  });

  it("is expired once the expiry has passed", () => {
    expect(linkStatus(linkWith({ expiresAt: inDays(-1) }), NOW)).toBe(
      "expired",
    );
  });

  it("is expired exactly at the expiry, not expiring", () => {
    expect(linkStatus(linkWith({ expiresAt: inDays(0) }), NOW)).toBe("expired");
  });

  it("is paused when switched off", () => {
    expect(linkStatus(linkWith({ isActive: false }), NOW)).toBe("paused");
  });

  it("reads a switched-off, run-out link as expired rather than paused", () => {
    const link = linkWith({ isActive: false, expiresAt: inDays(-1) });
    expect(linkStatus(link, NOW)).toBe("expired");
  });
});

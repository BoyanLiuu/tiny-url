import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LinkStatusChip } from "@/components/link-status-chip";
import type { Link } from "@/lib/api/types";

const link = (overrides: Partial<Link>): Link => ({
  id: "lnk_1",
  slug: "Xk3pQ9a",
  destinationUrl: "https://example.com/",
  title: "A link",
  clerkUserId: "user_mock_owner",
  isActive: true,
  expiresAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  totalClicks: 0,
  ...overrides,
});

const NOW = new Date("2026-11-20T12:00:00.000Z");

describe("the status chip", () => {
  it("leaves the year off a date in this year, as the design draws it", () => {
    render(
      <LinkStatusChip
        link={link({ expiresAt: "2026-10-31T12:00:00.000Z" })}
        now={NOW}
      />,
    );

    expect(screen.getByText(/^Expired \d+ Oct$/)).toBeInTheDocument();
  });

  it("gives the year on a date in another one", () => {
    // "Expired 31 Oct" on a link that ended last year reads as last month.
    render(
      <LinkStatusChip
        link={link({ expiresAt: "2025-10-31T12:00:00.000Z" })}
        now={NOW}
      />,
    );

    expect(screen.getByText(/^Expired \d+ Oct 2025$/)).toBeInTheDocument();
  });

  it("reads a switched-off link as paused, with no date", () => {
    render(<LinkStatusChip link={link({ isActive: false })} now={NOW} />);

    expect(screen.getByText("Paused")).toBeInTheDocument();
  });

  it("reads a switched-off, run-out link as expired", () => {
    // Turning it back on would not revive it, so expiry outranks the switch.
    render(
      <LinkStatusChip
        link={link({ isActive: false, expiresAt: "2026-10-31T12:00:00.000Z" })}
        now={NOW}
      />,
    );

    expect(screen.getByText(/^Expired \d+ Oct$/)).toBeInTheDocument();
  });
});

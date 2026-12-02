import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ShowcaseLinks } from "@/components/showcase-links";
import { ShowcaseStats } from "@/components/showcase-stats";

/**
 * Two properties, both of which a later edit could quietly break.
 */
describe("the landing page's samples", () => {
  it("offer nothing to click", () => {
    const { container } = render(
      <>
        <ShowcaseLinks />
        <ShowcaseStats />
      </>,
    );

    // A landing page that hands a visitor a dead copy button teaches them the
    // product is broken. The real controls are a sign-in away.
    expect(container.querySelectorAll("button, a, input")).toHaveLength(0);
  });

  it("read the same a year from now, since the status chip is a clock", () => {
    // Asserting against today proves nothing: the sample's date is days away,
    // so the real clock and the fixed one agree until it passes. Standing a
    // year ahead is what shows the chip is not reading the wall clock —
    // otherwise this page quietly starts advertising an expired link.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-06-01T12:00:00.000Z"));

    try {
      render(<ShowcaseLinks />);

      expect(screen.getByText("Expires 6 Dec")).toBeInTheDocument();
      expect(screen.getByText("Live")).toBeInTheDocument();
      expect(screen.getByText("Paused")).toBeInTheDocument();
      expect(screen.queryByText(/^Expired/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("say they are samples rather than implying they are yours", () => {
    render(<ShowcaseLinks />);
    expect(
      screen.getByText(/Three sample links as the dashboard lists them/),
    ).toBeInTheDocument();
  });
});

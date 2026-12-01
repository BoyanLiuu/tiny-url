import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppHeader } from "@/components/app-header";

const pathname = { current: "/dashboard" };

vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
}));

describe("the signed-in header", () => {
  it("takes the avatar's initials from the display name, not the login", () => {
    pathname.current = "/dashboard";
    render(<AppHeader />);

    // `samrivera` is one word, so initials taken from the login read "SA".
    // The design's avatar says "SR", which only the display name can give.
    expect(screen.getByText("SR")).toBeInTheDocument();
    expect(screen.getByText("samrivera")).toBeInTheDocument();
  });

  it("marks the tab for the page you are on", () => {
    pathname.current = "/dashboard/new";
    render(<AppHeader />);

    expect(screen.getByRole("link", { name: "New link" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Your links" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("keeps “Your links” marked on one link's own page", () => {
    // Every row's title and Edit action goes here, and an exact path match
    // left the header with no tab marked at all once you followed one.
    pathname.current = "/dashboard/lnk_1";
    render(<AppHeader />);

    expect(screen.getByRole("link", { name: "Your links" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "New link" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});

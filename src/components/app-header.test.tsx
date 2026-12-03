import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppHeader } from "@/components/app-header";

const pathname = { current: "/dashboard" };

vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
}));

/*
 * `useClerk` is stubbed because the header's Sign out calls it, and these
 * tests render the header without `ClerkProvider` — which is the whole point
 * of the provider living in the dashboard layout rather than at the root. The
 * sign-out call itself is not what these tests are about.
 */
const signOut = vi.fn();
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut }) }));

/** The account the design's avatar was drawn from. */
const SAM = { name: "Sam Rivera" };

describe("the signed-in header", () => {
  it("takes the avatar's initials from the display name, not the login", () => {
    pathname.current = "/dashboard";
    render(<AppHeader account={SAM} />);

    // Two words, so the initials are the first letter of each. A one-word
    // name — a login, or a provider that gave none — falls back to its first
    // two letters instead, which is why `initials` takes the display name.
    expect(screen.getByText("SR")).toBeInTheDocument();
    expect(screen.getByText("Sam Rivera")).toBeInTheDocument();
  });

  it("marks the tab for the page you are on", () => {
    pathname.current = "/dashboard/new";
    render(<AppHeader account={SAM} />);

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
    render(<AppHeader account={SAM} />);

    expect(screen.getByRole("link", { name: "Your links" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "New link" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});

describe("the header without a session", () => {
  it("shows no account at all rather than an empty avatar", () => {
    /*
     * `account` is null in two cases that look the same from here: the
     * Suspense fallback, which renders before `currentUser()` resolves, and a
     * visitor with no session. Drawing an avatar with no initials in it would
     * flash an empty circle on every dashboard load.
     */
    pathname.current = "/dashboard";
    render(<AppHeader account={null} />);

    expect(screen.queryByText("SR")).not.toBeInTheDocument();
    expect(screen.queryByText("Sam Rivera")).not.toBeInTheDocument();
    // The tabs are still there: the shell is not the account.
    expect(
      screen.getByRole("link", { name: "Your links" }),
    ).toBeInTheDocument();
  });

  it("still offers Sign out, which is how you leave a half-loaded page", () => {
    pathname.current = "/dashboard";
    render(<AppHeader account={null} />);

    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
  });
});

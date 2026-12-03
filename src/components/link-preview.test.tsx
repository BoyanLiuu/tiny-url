import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LinkPreview } from "@/components/link-gone";

/**
 * The preview sheet, and one assertion here is the whole reason this file
 * exists.
 */
describe("LinkPreview", () => {
  it("sends Continue through the short link, not straight to the destination", () => {
    /*
     * THE BUG THIS CATCHES. The sheet tells the visitor, in so many words,
     * that following this button counts as a click. The first version linked
     * `href={destinationUrl}` — straight past `GET /:slug`, so there was no
     * 302, no click row, and a page of ours asserting the opposite.
     *
     * Routing through the short link also re-runs the guards, so a link paused
     * in the seconds since this page rendered is not followed anyway.
     */
    render(
      <LinkPreview
        slug="launch"
        destinationUrl="https://example.com/blog/launching-the-thing"
      />,
    );

    const action = screen.getByRole("link", { name: /continue to the site/i });
    expect(action).toHaveAttribute("href", "/launch");
    expect(action.getAttribute("href")).not.toContain("example.com");
  });

  it("makes Continue the primary, not the way out", () => {
    // The sheet's default action is "Shorten a link" as the ink button. Left
    // alone, the recipient's actual action would have been the secondary one
    // and the page's own subject the afterthought.
    render(
      <LinkPreview slug="launch" destinationUrl="https://example.com/x" />,
    );

    expect(
      screen.getByRole("link", { name: /continue to the site/i }),
    ).toHaveClass("btn-ink");
    expect(
      screen.queryByRole("link", { name: /shorten a link/i }),
    ).not.toBeInTheDocument();
  });

  it("leads with the host, because that is what someone checking a link reads", () => {
    // `evil.example` buried mid-URL is exactly what a preview is for, so the
    // host is the headline and the full address is printed under it.
    render(
      <LinkPreview
        slug="launch"
        destinationUrl="https://evil.example/login?redirect=https://bank.example"
      />,
    );

    expect(screen.getByText("evil.example")).toBeInTheDocument();
    expect(
      screen.getByText(
        "https://evil.example/login?redirect=https://bank.example",
      ),
    ).toBeInTheDocument();
  });

  it("still shows the address when the destination will not parse", () => {
    // Nothing stores an unparseable destination — every write goes through
    // `assertValidDestination` — but this page prints what the database holds,
    // and a page that throws is a worse answer than one with no headline.
    render(<LinkPreview slug="launch" destinationUrl="not a url" />);

    expect(screen.getByText("not a url")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /continue to the site/i }),
    ).toHaveAttribute("href", "/launch");
  });

  it("says plainly that looking did not count", () => {
    // The honesty the whole feature rests on. If this line goes, nothing tells
    // the visitor whether they have already been counted.
    render(
      <LinkPreview slug="launch" destinationUrl="https://example.com/x" />,
    );

    expect(screen.getByText(/did not count as a click/i)).toBeInTheDocument();
  });
});

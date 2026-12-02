import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LinkEnded, LinkNotFound } from "@/components/link-gone";
import { instantFromDateInput } from "@/lib/links/validate";

describe("the not-found page", () => {
  it("says there is no link, not that it ended", () => {
    render(<LinkNotFound slug="abc1234" />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "There’s no link at this address",
    );
    // §3: a deleted link reads as never having existed, so this page must not
    // imply there was ever something here.
    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
  });

  it("warns that short addresses are case-sensitive", () => {
    render(<LinkNotFound slug="abc1234" />);
    expect(screen.getByText(/care about capitals/)).toBeInTheDocument();
  });

  it("offers a way on", () => {
    render(<LinkNotFound />);
    expect(
      screen.getByRole("link", { name: "Shorten a link" }),
    ).toHaveAttribute("href", "/");
  });
});

describe("the ended page", () => {
  it("gives the date an owner set, in the viewer's own calendar", () => {
    // The stored value is an instant at the end of that local day, which is
    // what the forms send; formatting it must give back the day typed.
    const stored = instantFromDateInput("2026-10-31");
    render(<LinkEnded slug="meetup-oct" reason="date" expiresAt={stored} />);

    expect(screen.getByText(/Its owner set it to stop on/)).toHaveTextContent(
      "Its owner set it to stop on 31 October 2026.",
    );
  });

  it("leaves the date to the browser to format, not the server", () => {
    // Both pages that show this render on the server, where
    // `Intl.DateTimeFormat` resolves to the *process's* zone — UTC on Vercel.
    // A link ended on 31 October in Los Angeles was announced as 1 November.
    const stored = instantFromDateInput("2026-10-31");
    render(<LinkEnded reason="date" expiresAt={stored} />);

    const when = screen.getByText("31 October 2026");
    expect(when.tagName).toBe("TIME");
    expect(when).toHaveAttribute("dateTime", stored);
  });

  it("drops the date rather than throwing when it cannot be read", () => {
    // A server component formatting an unreadable date is a `RangeError` that
    // takes the whole page with it, not one sentence losing its date.
    render(<LinkEnded slug="x" reason="date" expiresAt="garbage" />);

    expect(screen.getByText("Its owner set it to stop.")).toBeInTheDocument();
  });

  it("gives no reason at all while the shell does not know one", () => {
    // The streamed page's fallback: a reason guessed here is one a paused
    // link's visitor reads for a frame before it changes its mind.
    render(<LinkEnded reason="unknown" />);

    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(/Its owner/)).not.toBeInTheDocument();
  });

  it("says paused when that is the reason, with no date", () => {
    render(<LinkEnded slug="old-cv" reason="paused" />);

    expect(
      screen.getByText("Its owner has paused it for now."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/stop on/)).not.toBeInTheDocument();
  });

  it("offers no click-limit reason, which was cut with max_clicks", () => {
    render(<LinkEnded slug="x" reason="date" expiresAt={null} />);
    expect(screen.queryByText(/click limit/i)).not.toBeInTheDocument();
  });

  it("tells the visitor the destination may still exist", () => {
    render(<LinkEnded slug="x" reason="paused" />);
    expect(screen.getByText(/may still be there/)).toBeInTheDocument();
  });
});

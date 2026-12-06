import { shortHost } from "@/lib/links/short-host";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EndedBody } from "@/app/(marketing)/ended/page";
import { instantFromDateInput } from "@/lib/links/validate";

/** Renders the body for a given query string, as the route would. */
const renderFor = async (params: Record<string, string | string[]>) =>
  render(await EndedBody({ searchParams: Promise.resolve(params) }));

describe("what the 410 page reads out of its URL", () => {
  it("shows a slug that is shaped like one", async () => {
    await renderFor({ slug: "meetup-oct" });
    expect(screen.getByText(`${shortHost()}/meetup-oct`)).toBeVisible();
  });

  it("shows no slug at all when it could not be one", async () => {
    // It is printed as one of this app's own addresses, so arbitrary text
    // there is a page asserting whatever a stranger wrote.
    await renderFor({ slug: "anything you like" });
    expect(screen.queryByText(/tiny-url\.vercel\.app/)).not.toBeInTheDocument();
  });

  it("reads the date as the day it names, not as a UTC instant", async () => {
    await renderFor({ until: "2026-10-31" });
    expect(screen.getByText(/stop on/)).toHaveTextContent("31 October 2026");
  });

  it("drops a date it cannot read rather than failing the page", async () => {
    await renderFor({ until: "garbage" });
    expect(screen.getByText("Its owner set it to stop.")).toBeVisible();
  });

  it("keeps a stored instant as the moment it is", async () => {
    const stored = instantFromDateInput("2026-10-31");
    await renderFor({ until: stored });
    expect(screen.getByText(/stop on/)).toHaveTextContent("31 October 2026");
  });

  it("reads paused as paused, and anything else as a date", async () => {
    const { unmount } = await renderFor({ reason: "paused" });
    expect(screen.getByText("Its owner has paused it for now.")).toBeVisible();
    unmount();

    await renderFor({ reason: "something else" });
    expect(screen.getByText("Its owner set it to stop.")).toBeVisible();
  });
});

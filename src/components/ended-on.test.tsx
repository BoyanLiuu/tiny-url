import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EndedOn } from "@/components/ended-on";
import { instantFromDateInput } from "@/lib/links/validate";

/**
 * Hydration, not plain render, because the bug lives in the gap between the
 * two: the server formats at UTC and only a real hydration pass can show
 * whether the browser's own reckoning ever replaces it.
 *
 * The suite runs at `America/Los_Angeles`, so "the end of 31 October there" is
 * a November instant and the two zones disagree.
 */
describe("the date a link stopped", () => {
  const stored = instantFromDateInput("2026-10-31");

  it("is the server's UTC day before there is a browser to ask", () => {
    // Off by at most a day, and the only thing a reader with no JavaScript
    // can be given.
    expect(renderToString(<EndedOn expiresAt={stored} />)).toContain(
      "1 November 2026",
    );
  });

  it("becomes the reader's own day once hydrated", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<EndedOn expiresAt={stored} />);
    document.body.append(container);

    await act(async () => {
      hydrateRoot(container, <EndedOn expiresAt={stored} />);
    });

    // `suppressHydrationWarning` leaves the server's text in place forever,
    // which is why this is a second render and not a silenced warning.
    expect(container.textContent).toContain("31 October 2026");
    expect(container.querySelector("time")).toHaveAttribute("datetime", stored);
  });
});

describe("a calendar day, which is what a typed URL carries", () => {
  it("prints the day it says, with no zone involved on either side", () => {
    // A day is not a moment. Built and formatted at UTC it reads the same in
    // every zone, so the server and the browser cannot disagree — where
    // resolving it to an instant made the server's zone decide, and `?until=
    // 2026-10-31` read as 1 November for anyone east of UTC.
    expect(renderToString(<EndedOn expiresAt="2026-10-31" />)).toContain(
      "31 October 2026",
    );
  });

  it("does not change on hydration, having nothing to correct", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<EndedOn expiresAt="2026-10-31" />);
    document.body.append(container);

    await act(async () => {
      hydrateRoot(container, <EndedOn expiresAt="2026-10-31" />);
    });

    expect(container.textContent).toContain("31 October 2026");
    expect(container.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-10-31",
    );
  });
});

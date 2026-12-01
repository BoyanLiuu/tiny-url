import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LinksView } from "@/components/links-view";
import { clearMockLinks, configureMock, resetMock } from "@/lib/api/mock";

/**
 * `LinksView` reads and writes the URL. The stub writes through to jsdom's own
 * history rather than to a variable beside it, because the view reads the live
 * URL when it merges a parameter — a separate store would have let a test pass
 * against a merge that cannot work in a browser.
 *
 * The stub writes history synchronously and `useSearchParams` reads it live,
 * which is the best case for the merge: in a browser the two are separated by
 * a transition. So these tests can show the merge works, never that the race
 * between the two writers is closed — that needs the browser spec.
 */
const replace = vi.fn((href: string) => {
  window.history.replaceState(null, "", href);
});

const search = () => window.location.search.replace(/^\?/, "");

const setUrl = (query: string) => {
  window.history.replaceState(null, "", query === "" ? "/" : `/?${query}`);
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/dashboard",
}));

const renderView = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <LinksView />
    </QueryClientProvider>,
  );
};

const rows = () => screen.getAllByRole("row").slice(1);

beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
  setUrl("");
  replace.mockClear();
});

describe("the populated list", () => {
  it("shows a row per link once loaded", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));
  });

  it("counts the links rather than the rows on screen", async () => {
    renderView();
    await waitFor(() =>
      expect(screen.getByText("5 links")).toBeInTheDocument(),
    );
  });

  it("shows an em dash where a link has no title, with a name for screen readers", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(screen.getByText("No title")).toBeInTheDocument();
  });

  it("gives every row action an accessible name that identifies its link", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));

    expect(
      screen.getByRole("button", { name: "Delete EXPLAIN ANALYZE notes" }),
    ).toBeInTheDocument();
    // An untitled link falls back to its slug, since nothing else names it.
    expect(
      screen.getByRole("button", { name: "Delete zR8vT2c" }),
    ).toBeInTheDocument();
  });

  it("lists the newest link first, which is the order §3's index supplies", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));

    // The seed is deliberately not in date order, so insertion order and
    // `created_at DESC` disagree and the caption's claim is actually tested.
    expect(rows()[0]).toHaveTextContent("Talk: indexes and you");
    expect(rows().at(-1)).toHaveTextContent("zR8vT2c");
  });

  it("does not offer a click-limit status, which was cut with max_clicks", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(screen.queryByText(/click limit/i)).not.toBeInTheDocument();
  });
});

describe("the states the design draws", () => {
  it("announces loading rather than showing an empty table", () => {
    configureMock({ latencyMs: 50 });
    renderView();
    expect(screen.getByRole("status")).toHaveTextContent("Loading your links");
  });

  it("offers a way out when the list fails, and says links still work", async () => {
    configureMock({ failure: "list" });
    renderView();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Your links didn’t load",
      ),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /still redirect and their clicks are still counted/,
    );
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });

  it("goes back to the loading state while the retry runs", async () => {
    configureMock({ failure: "list" });
    renderView();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    // Long enough that the assertion lands inside the refetch: a click
    // through jsdom costs tens of milliseconds on its own.
    configureMock({ failure: "none", latencyMs: 300 });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    // With no data behind it, a retried query is pending again, so the
    // skeleton is what answers the click. The button needs no state of its
    // own — unlike the one over stale rows, which has no skeleton to show.
    expect(screen.getByRole("status")).toHaveTextContent("Loading your links");
    await waitFor(() => expect(rows()).toHaveLength(5));
  });

  it("hides the toolbar when there are no links at all", async () => {
    clearMockLinks();
    renderView();

    await waitFor(() =>
      expect(screen.getByText("No links yet")).toBeInTheDocument(),
    );
    expect(
      screen.queryByLabelText("Search your links"),
    ).not.toBeInTheDocument();
  });

  it("keeps the toolbar when a search matched nothing, since that is the way out", async () => {
    setUrl("q=zzzzz");
    renderView();

    await waitFor(() =>
      expect(screen.getByText(/No links match/)).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Search your links")).toBeInTheDocument();
  });

  it("stops promising a count once the load has failed", async () => {
    configureMock({ failure: "list" });
    renderView();

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    // It sits in an aria-live region, so a count that is never coming would be
    // announced beside the error that says it isn't.
    expect(screen.queryByText("Counting your links")).not.toBeInTheDocument();
  });

  it("does not claim the account is empty while a search is active", async () => {
    setUrl("q=zzzzz");
    renderView();

    // "0 links" would read as having none at all; there are five.
    await waitFor(() =>
      expect(screen.getByText("0 matching")).toBeInTheDocument(),
    );
    expect(screen.queryByText("0 links")).not.toBeInTheDocument();
  });
});

describe("filters live in the URL", () => {
  it("writes the chosen status to the URL rather than to component state", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));

    await userEvent.click(screen.getByRole("button", { name: /^Live/ }));

    expect(replace).toHaveBeenCalled();
    expect(search()).toContain("status=live");
  });

  it("drops the status from the URL when it goes back to all", async () => {
    setUrl("status=live");
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(3));

    await userEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(search()).not.toContain("status");
  });

  it("reads the filter from the URL on first render", async () => {
    setUrl("status=ended");
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it("searches for the word “all” rather than reading it as the default status", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));

    await userEvent.type(screen.getByLabelText("Search your links"), "all");

    // "all" means no status filter, and it is also a word. One rule for both
    // keys dropped `q=all` as a default, which left the box and the URL
    // permanently out of step and the debounce re-sending on every render.
    await waitFor(() => expect(search()).toContain("q=all"));
  });

  it("shows every chip's count while one chip is selected", async () => {
    setUrl("status=live");
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(3));

    const chips = screen.getByRole("group", { name: "Show" });
    expect(
      within(chips).getByRole("button", { name: /^Ended/ }),
    ).toHaveTextContent("2");
  });

  it("marks the selected chip pressed", async () => {
    setUrl("status=live");
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(screen.getByRole("button", { name: /^Live/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /^All/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("keeps the search when a chip is clicked before the search has committed", async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));

    await userEvent.type(screen.getByLabelText("Search your links"), "example");
    await waitFor(() => expect(search()).toContain("q=example"));
    await userEvent.click(screen.getByRole("button", { name: /^Live/ }));

    // Both writers merge one key onto whatever else is in the URL. Merging
    // onto the params of the render each was made in, whichever landed second
    // overwrote the first.
    expect(search()).toContain("q=example");
    expect(search()).toContain("status=live");
  });

  it("counts what the status filter leaves, not what the search found", async () => {
    setUrl("status=live");
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(3));

    // `counts.all` is 5 here, which would promise two rows that are filtered
    // out — and the Ended chip beside it would be reading 2 at the same time.
    expect(screen.getByText("3 matching")).toBeInTheDocument();
    expect(screen.queryByText("5 matching")).not.toBeInTheDocument();
  });

  it("keeps the toolbar when a filtered load fails, since the filter caused it", async () => {
    setUrl("status=ended");
    configureMock({ failure: "list" });
    renderView();

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    // Without it, the only control that could undo the failing filter is gone
    // and "Try again" just re-runs the same query.
    expect(screen.getByLabelText("Search your links")).toBeInTheDocument();
  });

  it("drops the toolbar when an unfiltered load fails, since there is nothing to filter", async () => {
    configureMock({ failure: "list" });
    renderView();

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(
      screen.queryByLabelText("Search your links"),
    ).not.toBeInTheDocument();
  });
});

describe("copying a short link", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();

  const setClipboard = (value: unknown) => {
    Object.defineProperty(navigator, "clipboard", {
      value,
      configurable: true,
      writable: true,
    });
  };

  const clickCopy = async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));
    await userEvent.click(
      screen.getByRole("button", {
        name: "Copy the link for EXPLAIN ANALYZE notes",
      }),
    );
  };

  beforeEach(() => {
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    setClipboard({ writeText });
  });

  it("copies the short URL and says so", async () => {
    await clickCopy();

    expect(writeText).toHaveBeenCalledWith(
      "https://tiny-url.vercel.app/Xk3pQ9a",
    );
    await waitFor(() => expect(screen.getByText("Copied")).toBeInTheDocument());
  });

  it("tells you what to do instead when the clipboard rejects", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await clickCopy();

    await waitFor(() =>
      expect(screen.getByText(/Select the address and copy it/)).toBeVisible(),
    );
  });

  it("starts the confirmation over when copy is pressed again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Advancing has to be wrapped: the timer's `setState` lands outside
    // React's own batching, so without this the DOM still shows the message
    // the timer just cleared and the test proves nothing.
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });

    try {
      await clickCopy();
      const button = screen.getByRole("button", {
        name: "Copy the link for EXPLAIN ANALYZE notes",
      });
      await waitFor(() => expect(screen.getByText("Copied")).toBeVisible());

      // Two seconds into the first click's 2.5s window, press it again.
      await advance(2000);
      await userEvent.click(button);
      await advance(1000);

      // Held as a bare string, the second answer was identical to the first,
      // so nothing changed and the message vanished on the first click's timer.
      expect(screen.getByText("Copied")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops saying Copied once the window has passed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await clickCopy();
      await waitFor(() => expect(screen.getByText("Copied")).toBeVisible());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      // The pair matters: without this, the test above passes against a
      // confirmation that never goes away for any reason.
      expect(screen.queryByText("Copied")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the same when writeText is missing from the clipboard object", async () => {
    // `clipboard?.writeText(...)` guards the missing object, not the missing
    // method: this threw out of the handler and left no feedback at all.
    setClipboard({});
    await clickCopy();

    expect(screen.getByText(/Select the address and copy it/)).toBeVisible();
  });

  it("says the same when writeText throws on the spot", async () => {
    writeText.mockImplementation(() => {
      throw new Error("not allowed");
    });
    await clickCopy();

    expect(screen.getByText(/Select the address and copy it/)).toBeVisible();
  });

  it("says the same when the clipboard API is absent, rather than nothing", async () => {
    // No secure context, no Clipboard API. `void navigator.clipboard?.write`
    // made this case silent, which is identical to a copy that worked.
    setClipboard(undefined);
    await clickCopy();

    expect(screen.getByText(/Select the address and copy it/)).toBeVisible();
  });
});

describe("deleting a link", () => {
  /** Opens the dialog on the seeded link whose alias is `Xk3pQ9a`. */
  const openDelete = async () => {
    renderView();
    await waitFor(() => expect(rows()).toHaveLength(5));
    await userEvent.click(
      screen.getByRole("button", { name: "Delete EXPLAIN ANALYZE notes" }),
    );
    return screen.getByRole("dialog");
  };

  const typeAlias = (alias: string) =>
    userEvent.type(screen.getByLabelText(/Type the alias/), alias);

  it("asks first, and says what is lost", async () => {
    const dialog = await openDelete();

    expect(dialog).toHaveTextContent("Delete this link?");
    expect(dialog).toHaveTextContent(/clicks go with it/);
    expect(dialog).toHaveTextContent(/cannot be undone/);
    // The reversible alternative has to be offered, or delete looks like the
    // only way to stop a link.
    expect(dialog).toHaveTextContent(/switch it off instead/);
  });

  it("leaves the link alone when the dialog is dismissed", async () => {
    await openDelete();
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(rows()).toHaveLength(5);
  });

  it("keeps delete disabled until the alias is typed", async () => {
    await openDelete();
    const confirm = screen.getByRole("button", { name: "Delete for good" });

    expect(confirm).toBeDisabled();
    await typeAlias("Xk3pQ9");
    expect(confirm).toBeDisabled();
    await typeAlias("a");
    expect(confirm).toBeEnabled();
  });

  it("does not accept a near miss of the alias", async () => {
    await openDelete();
    // Aliases are case-sensitive — §4's base62 codes differ by case alone.
    await typeAlias("xk3pq9a");
    expect(
      screen.getByRole("button", { name: "Delete for good" }),
    ).toBeDisabled();
  });

  it("asks the keyboard not to capitalise the alias", async () => {
    await openDelete();

    // Case-sensitive and exact, so a phone's default capitalisation made a
    // lowercase alias impossible to type and delete impossible to reach.
    expect(screen.getByLabelText(/Type the alias/)).toHaveAttribute(
      "autocapitalize",
      "none",
    );
  });

  it("removes the row once confirmed", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(screen.queryByText("EXPLAIN ANALYZE notes")).not.toBeInTheDocument();
  });

  it("forgets the typed alias when the dialog opens on another link", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));

    await userEvent.click(
      screen.getByRole("button", { name: "Delete Launch post" }),
    );

    expect(screen.getByLabelText(/Type the alias/)).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Delete for good" }),
    ).toBeDisabled();
  });

  it("says so when the delete fails, and keeps the row", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    configureMock({ failure: "create" });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/didn’t delete/),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/still here/);
    expect(rows()).toHaveLength(5);
    expect(screen.getByText("EXPLAIN ANALYZE notes")).toBeInTheDocument();
  });

  it("does not carry one row's failure into the next row's dialog", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    configureMock({ failure: "create" });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Delete Launch post" }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("treats Escape as keeping the link", async () => {
    const dialog = await openDelete();

    // The browser fires `cancel` on Escape. Dispatched directly because the
    // jsdom stub for `<dialog>` has no key handling of its own.
    fireEvent(dialog, new Event("cancel", { cancelable: true }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(rows()).toHaveLength(5);
  });

  it("ignores Escape while the delete is in flight", async () => {
    const dialog = await openDelete();
    await typeAlias("Xk3pQ9a");
    configureMock({ latencyMs: 40 });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    fireEvent(dialog, new Event("cancel", { cancelable: true }));

    // Closing here would read as "kept" over a row that is being deleted.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(4));
  });

  it("cannot be dismissed while the delete is in flight", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    configureMock({ latencyMs: 40 });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    // The request is gone and cannot be recalled, so "Keep it" must not read
    // as though the link was kept while it is being deleted anyway.
    expect(screen.getByRole("button", { name: "Keep it" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();

    await waitFor(() => expect(rows()).toHaveLength(4));
  });

  it("keeps the rows and says they are stale when the refresh after a delete fails", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    // The delete itself goes through; only the list refetch behind it fails.
    configureMock({ failure: "list" });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/from a moment ago/),
    );
    // The stale rows stay, and so does the toolbar that filters them.
    expect(rows()).toHaveLength(5);
    expect(screen.getByLabelText("Search your links")).toBeInTheDocument();
    expect(
      screen.queryByText("Your links didn’t load"),
    ).not.toBeInTheDocument();
  });

  it("says its retry is running, having no skeleton to show over stale rows", async () => {
    await openDelete();
    await typeAlias("Xk3pQ9a");
    configureMock({ failure: "list" });
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/from a moment ago/),
    );

    configureMock({ failure: "none", latencyMs: 300 });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    // The rows are still there, so the query is fetching rather than pending
    // and nothing else on screen changes. Without this the click did nothing
    // visible and invited another.
    expect(screen.getByRole("button", { name: "Trying…" })).toBeDisabled();
    await waitFor(() => expect(rows()).toHaveLength(4));
  });
});

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { LinksToolbar } from "@/components/links-toolbar";

/**
 * The toolbar is tested apart from the view because the behaviour at issue is
 * what it does when the `query` prop arrives *late* — the URL catching up with
 * what was typed a moment ago. Driving that from the view would mean
 * reproducing the router's timing; here it is a rerender with a chosen value.
 */
const renderToolbar = (query: string, onQueryChange = vi.fn()) => {
  // The handlers are fresh arrows on every render, because that is how a
  // parent writes them unless it goes out of its way not to, and the
  // debounce must not depend on their identity.
  const toolbar = (current: string) => (
    <LinksToolbar
      status="all"
      query={current}
      counts={undefined}
      onStatusChange={() => {}}
      onQueryChange={(next: string) => onQueryChange(next)}
    />
  );

  const view = render(toolbar(query));

  return {
    onQueryChange,
    box: screen.getByLabelText("Search your links"),
    arrive: (next: string) => view.rerender(toolbar(next)),
  };
};

describe("the search box", () => {
  it("sends what was typed, once, after the pause", async () => {
    const { onQueryChange, box } = renderToolbar("");

    await userEvent.type(box, "launch");

    await waitFor(() => expect(onQueryChange).toHaveBeenCalledWith("launch"));
    expect(onQueryChange).toHaveBeenCalledTimes(1);
  });

  it("keeps counting down from the last keystroke when the parent re-renders", async () => {
    vi.useFakeTimers();
    try {
      const sent = vi.fn();
      const { box, arrive } = renderToolbar("", sent);

      fireEvent.change(box, { target: { value: "ex" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });

      arrive("");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });

      // 300ms after the keystroke, past the 250ms pause. With the callback in
      // the effect's dependencies, the re-render at 200ms restarted the clock
      // and this had not been sent yet.
      expect(sent).toHaveBeenCalledWith("ex");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not restart the pause when the URL echoes back mid-word", async () => {
    vi.useFakeTimers();
    try {
      const sent = vi.fn();
      const { box, arrive } = renderToolbar("", sent);
      const advance = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });

      fireEvent.change(box, { target: { value: "exam" } });
      await advance(250);
      expect(sent).toHaveBeenCalledWith("exam");

      fireEvent.change(box, { target: { value: "example" } });
      await advance(100);
      // The URL arrives with "exam" while "example" is still waiting.
      arrive("exam");
      await advance(160);

      // 260ms after the last keystroke. With `query` in the effect's deps, the
      // echo restarted the clock and this had not been sent.
      expect(sent).toHaveBeenCalledWith("example");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps later keystrokes when the URL echoes an earlier one back", async () => {
    const { onQueryChange, box, arrive } = renderToolbar("");

    await userEvent.type(box, "exam");
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledWith("exam"));

    // The commit for "exam" is on its way back while the typing continues.
    await userEvent.type(box, "ple");
    arrive("exam");

    expect(box).toHaveValue("example");
    await waitFor(() => expect(onQueryChange).toHaveBeenCalledWith("example"));
  });

  it("adopts a query that did not come from the box, which is how back works", async () => {
    const { box, arrive } = renderToolbar("");

    await userEvent.type(box, "exam");
    arrive("launch");

    expect(box).toHaveValue("launch");
  });

  it("clears the box when the search is cleared elsewhere", async () => {
    const { box, arrive } = renderToolbar("launch");

    expect(box).toHaveValue("launch");
    arrive("");

    expect(box).toHaveValue("");
  });
});

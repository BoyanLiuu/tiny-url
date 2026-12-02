"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { LinkStatusFilter } from "@/lib/api/types";

const SEARCH_DEBOUNCE_MS = 250;

const CHIPS = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "ended", label: "Ended" },
] as const satisfies readonly { value: LinkStatusFilter; label: string }[];

/**
 * The filter chips and the search box.
 *
 * Counts come from the server and cover every link the search matches, not the
 * rows on screen — so standing on Live still shows how many are Ended. They
 * are passed in rather than derived here for that reason.
 *
 * The search is debounced because every keystroke is a request. The input
 * keeps its own value so typing stays responsive while the URL lags behind it.
 */
export const LinksToolbar = ({
  status,
  query,
  counts,
  onStatusChange,
  onQueryChange,
}: {
  status: LinkStatusFilter;
  query: string;
  counts: Record<LinkStatusFilter, number> | undefined;
  onStatusChange: (status: LinkStatusFilter) => void;
  onQueryChange: (query: string) => void;
}) => {
  const [typed, setTyped] = useState(query);
  const [lastQuery, setLastQuery] = useState(query);
  const [sent, setSent] = useState(query);

  // The URL is the source of truth, so a back navigation or a search cleared
  // from elsewhere has to pull the input back into step with it. Adjusted
  // during render rather than in an effect: an effect that calls setState runs
  // after a commit and triggers a second one, which is what `setState` in an
  // effect costs and what the lint rule is about. React handles a set during
  // render by re-running this component before anything is painted.
  //
  // Both conditions are load-bearing, and each covers a way of fighting the
  // typist:
  //
  //  - on a *change* of `query`, not on `query` differing from the box. They
  //    differ for the whole stretch between sending a search and the URL
  //    coming back with it, and resyncing in there empties the box mid-word.
  //  - and not when the change is this box's own echo, or every key pressed
  //    while the write was in flight is lost: type "example" at speed and it
  //    would snap back to "exam" with the caret after it.
  if (query !== lastQuery) {
    setLastQuery(query);
    if (query !== sent) setTyped(query);
  }

  // The pause counts down from the last keystroke and nothing else, so the
  // effect below depends on `typed` alone. Everything else it needs is read
  // through a ref when the timer fires, because anything in that dependency
  // array is something that restarts the 250ms:
  //
  //  - `onQueryChange` is a fresh arrow on every parent render, which is how
  //    anyone writes a handler, so every list response postponed the search
  //    it was typed for.
  //  - `query` changes when the URL comes back with what was just sent, which
  //    is mid-word if the typing continued — the same 250ms again, triggered
  //    by this box's own write.
  const latest = useRef({ onQueryChange, query });
  useEffect(() => {
    latest.current = { onQueryChange, query };
  }, [onQueryChange, query]);

  useEffect(() => {
    // Nothing to send when the box already holds what the URL does: the box
    // was just filled from it, or this is the first render.
    if (typed === latest.current.query) return;
    const timer = setTimeout(() => {
      setSent(typed);
      latest.current.onQueryChange(typed);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-md py-md">
      <fieldset className="groove">
        <legend className="sr-only">Show</legend>
        {CHIPS.map((chip) => {
          const selected = status === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onStatusChange(chip.value)}
              className={`groove-item ${selected ? "groove-on" : ""}`}
            >
              {chip.label}{" "}
              {/* `app.css`'s `.groove .count`: muted, mono and tabular, so
                  the numbers do not shuffle the labels as they change. */}
              <span className="font-outlier text-xs text-muted tabular">
                {counts?.[chip.value] ?? "—"}
              </span>
            </button>
          );
        })}
      </fieldset>

      {/* Full width on a phone, where a fixed 22rem is wider than the
          screen; its own size once there is room beside the chips. */}
      <div className="relative w-full sm:w-auto">
        <label htmlFor="link-search" className="sr-only">
          Search your links
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-sm size-[15px] -translate-y-1/2 text-muted"
        />
        <input
          id="link-search"
          type="search"
          autoComplete="off"
          placeholder="Title, alias or address"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          // `--control` tall and shading on hover, like every other field —
          // `fieldClassName` cannot be reused here because the icon needs the
          // left padding and the box needs its own width.
          className="min-h-[var(--control)] w-full rounded-input border border-rule-2 bg-cotton pr-md pl-9 text-sm transition-colors hover:bg-paper-2 sm:w-[22rem]"
        />
      </div>
    </div>
  );
};

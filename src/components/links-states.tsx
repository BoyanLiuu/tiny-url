import NextLink from "next/link";

/**
 * The states the list can be in other than populated. Copy is the design
 * file's own, with three departures from it, none of them silent:
 *
 *  - Its empty state offers "an alias, a stop date or a click limit", and
 *    click limits were cut with `max_clicks`.
 *  - Its empty state also carries a working shorten form. That form belongs to
 *    the create screen, which is not built yet; until it is, this points at
 *    the two places that can make a link rather than growing a third copy.
 *  - `LinksStale` is not drawn at all. The design has one error state, which
 *    assumes the list either loaded or did not — a refresh that fails while
 *    rows are already on screen is a third case, and showing the full panel
 *    there threw away the rows it was describing.
 */

const SKELETON_ROWS = 5;

export const LinksLoading = () => (
  <div aria-busy="true">
    <p className="sr-only" role="status">
      Loading your links
    </p>
    <div className="flex flex-col">
      {Array.from({ length: SKELETON_ROWS }, (_, row) => (
        <div
          key={row}
          className="flex items-center gap-md border-b border-rule py-md"
          aria-hidden="true"
        >
          <span className="h-4 w-[18%] rounded-input bg-paper-3" />
          <span className="h-4 w-[34%] rounded-input bg-paper-3" />
          <span className="h-4 w-[12%] rounded-input bg-paper-3" />
          <span className="h-4 w-[14%] rounded-input bg-paper-3" />
        </div>
      ))}
    </div>
  </div>
);

export const LinksEmpty = () => (
  <div className="flex flex-col items-start gap-sm py-2xl">
    <h2 className="text-section">No links yet</h2>
    <p className="max-w-[46ch] text-sm text-muted">
      Paste a long address to make your first one. Its clicks show up here,
      counted by day.
    </p>
    <p className="text-sm text-muted">
      Start from{" "}
      <NextLink href="/" className="underline">
        the homepage
      </NextLink>
      , or open{" "}
      <NextLink href="/dashboard/new" className="underline">
        New link
      </NextLink>{" "}
      to set an alias, a title or a stop date.
    </p>
  </div>
);

export const LinksError = ({ onRetry }: { onRetry: () => void }) => (
  <div className="flex flex-col items-start gap-sm py-2xl" role="alert">
    <h2 className="text-section">Your links didn’t load</h2>
    <p className="max-w-[52ch] text-sm text-muted">
      The list couldn’t be fetched just now. Your links still redirect and their
      clicks are still counted.
    </p>
    {/*
     * No pending state on this one, unlike `LinksStale`: there is no data
     * behind a failed first load, so the retry puts the whole view back into
     * its loading state and the skeleton is the answer to the click.
     */}
    <button
      type="button"
      onClick={onRetry}
      className="rounded-input bg-ink px-md py-xs text-sm text-cotton"
    >
      Try again
    </button>
  </div>
);

/**
 * A refresh failed while rows are already on screen — after a delete, say. The
 * rows below it are real but out of date, which is worth saying and not worth
 * replacing them over.
 */
export const LinksStale = ({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying: boolean;
}) => (
  <p
    className="flex flex-wrap items-center gap-sm py-sm text-sm text-muted"
    role="alert"
  >
    These rows are from a moment ago — the list didn’t refresh.
    <button
      type="button"
      onClick={onRetry}
      disabled={retrying}
      className="rounded-input border border-rule-2 bg-cotton px-md py-2xs text-sm disabled:opacity-60"
    >
      {retrying ? "Trying…" : "Try again"}
    </button>
  </p>
);

/**
 * Distinct from empty, and the design draws it separately for a reason: an
 * empty list is a thing to fix by creating a link, a search with no matches is
 * a thing to fix by changing the search.
 */
export const LinksNoMatch = ({ onClear }: { onClear: () => void }) => (
  <div className="flex flex-col items-start gap-sm py-2xl">
    <p className="text-sm text-muted">
      No links match. Clear the search or show all links.
    </p>
    <button
      type="button"
      onClick={onClear}
      className="rounded-input border border-rule-2 bg-cotton px-md py-xs text-sm"
    >
      Clear search
    </button>
  </div>
);

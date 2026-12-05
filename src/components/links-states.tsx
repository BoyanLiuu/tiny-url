"use client";

import NextLink from "next/link";
import { useEffect, useRef } from "react";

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

/**
 * The session went away — an expired one, or a sign-out in another tab.
 *
 * ITS OWN STATE, because `LinksError`'s Retry cannot fix a 401: the request
 * will be refused identically however many times it is sent, and a button that
 * can never succeed is worse than no button. The `unauthenticated` code exists
 * precisely so this can be told apart from "the list didn't load", and until
 * now nothing read it.
 *
 * A link rather than a redirect: being moved off the page you were looking at,
 * without asking, is startling — and the dashboard is protected in middleware
 * anyway, so the next navigation sends you to sign in regardless.
 */
export const LinksSignedOut = () => (
  <div className="flex flex-col items-start gap-sm py-2xl" role="alert">
    <h2 className="text-section">You’re signed out</h2>
    <p className="max-w-[52ch] text-sm text-muted">
      Your session ended, so your links can’t be shown. They are all still here
      — signing back in brings them back.
    </p>
    <NextLink href="/sign-in" className="btn-sm btn-ink no-underline">
      Sign in
    </NextLink>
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
    <button type="button" onClick={onRetry} className="btn-sm btn-ink">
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
      className="btn-sm btn-card"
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
    <button type="button" onClick={onClear} className="btn-sm btn-card">
      Clear search
    </button>
  </div>
);

/**
 * Previous and next, with the slice named between them.
 *
 * The design draws no pager — its fixture is eight links on one page — so this
 * is the project's own, kept to the two controls that cannot be ambiguous. It
 * says which rows you are looking at rather than only which page: "21–37 of
 * 37" answers *am I at the end* without counting pages in your head.
 */
export const LinksPager = ({
  page,
  pageSize,
  totalLinks,
  onPage,
}: {
  page: number;
  pageSize: number;
  totalLinks: number;
  onPage: (page: number) => void;
}) => {
  const lastPage = Math.max(Math.ceil(totalLinks / pageSize), 1);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);

  /*
   * THE BUTTON YOU PRESSED DISABLES ITSELF UNDER YOUR FINGER, AND THE BROWSER
   * DROPS THE CURSOR WHEN IT DOES.
   *
   * Pressing Next onto the last page disables Next; pressing Previous onto the
   * first disables Previous. A disabled element cannot hold focus, so focus
   * fell to `<body>` and a keyboard user started again from the top of the
   * page. Measured before fixing: same DOM node, `disabled=true`,
   * `activeElement` = BODY.
   *
   * It surfaced as a FLAKY TEST rather than a bug report — the step-7 test
   * asserted the cursor was kept and passed only when the refetch was slow
   * enough that the assertion ran before the button disabled. So it was
   * asserting a state that exists for a few milliseconds, and the settled
   * state was wrong.
   *
   * Focus moves to the OPPOSITE button, which is the only remaining control
   * that does anything: from a disabled Next to Previous, and from a disabled
   * Previous to Next. Not the table, because the thing the reader was doing
   * was paging.
   *
   * `useEffect` rather than an `onClick` handler, because the disabling
   * happens on a later render — when the response arrives and `totalLinks`
   * tells us which page is last. At click time there is nothing to react to.
   */
  useEffect(() => {
    const active = document.activeElement;

    if (active === next.current && next.current?.disabled === true) {
      previous.current?.focus();
      return;
    }
    if (active === previous.current && previous.current?.disabled === true) {
      next.current?.focus();
    }
  }, [page, lastPage]);

  if (lastPage === 1) return null;

  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalLinks);

  return (
    <nav
      aria-label="Pages"
      className="flex flex-wrap items-center justify-between gap-md py-lg"
    >
      {/*
       * Announced, because the rows change without the page moving: a reader
       * who followed Next needs to be told what arrived.
       */}
      <p aria-live="polite" className="text-sm text-muted">
        {first}–{last} of {totalLinks}
      </p>

      <div className="flex items-center gap-sm">
        <button
          ref={previous}
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className="btn-sm btn-card"
        >
          Previous
        </button>
        <span className="text-xs text-muted">
          Page {page} of {lastPage}
        </span>
        <button
          ref={next}
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= lastPage}
          className="btn-sm btn-card"
        >
          Next
        </button>
      </div>
    </nav>
  );
};

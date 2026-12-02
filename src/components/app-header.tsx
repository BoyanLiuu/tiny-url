"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Wordmark } from "@/components/wordmark";
import { MOCK_OWNER_DISPLAY_NAME, MOCK_OWNER_NAME } from "@/lib/api/mock";

const TABS = [
  { href: "/dashboard", label: "Your links" },
  { href: "/dashboard/new", label: "New link" },
] as const;

/**
 * "Your links" covers the whole section, so a link's own page keeps it marked
 * rather than leaving no tab current at all — `app.js` in the prototype has
 * this exact rule, including the one exception, and the exception is why a
 * prefix test alone is wrong: `/dashboard/new` is under `/dashboard` and is
 * its own tab.
 */
const isCurrent = (href: string, pathname: string | null) => {
  // Null while the boundary's fallback renders: the path is not known yet, so
  // nothing is current rather than guessing and flickering.
  if (pathname === null) return false;
  if (href === "/dashboard/new") return pathname === "/dashboard/new";
  return pathname.startsWith("/dashboard") && pathname !== "/dashboard/new";
};

/**
 * `Sam Rivera` becomes `SR`. A single word becomes its first two letters,
 * which is why this is given the display name and not the login: `samrivera`
 * is one word and would read `SA`, where the design's avatar says `SR`.
 */
const initials = (name: string) => {
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
};

/**
 * The signed-in header's markup, with the current tab passed in rather than
 * read. The design swaps the marketing header for this: tabs, the account,
 * and Sign out. There is no session until step 7, so the account shown is the
 * mock owner and Sign out goes nowhere; Clerk's own components replace both.
 *
 * It is split from the read because `usePathname` is runtime data under
 * `cacheComponents`: on a static route Next knows the path at build time, but
 * a dynamic segment like `/dashboard/[id]` makes it unknowable, and the build
 * fails unless the read sits inside a Suspense boundary. Rendering this with
 * `pathname={null}` is that boundary's fallback, so the header is present from
 * the first paint with no tab marked yet, rather than a gap where it belongs.
 */
export const AppHeaderChrome = ({ pathname }: { pathname: string | null }) => {
  return (
    <header className="border-b border-rule bg-paper">
      {/*
       * A tighter gap on a phone instead of hiding the tabs, which is what
       * `app.css` does at 60rem. Twelve pixels of gap buys the 7px the row
       * was over at 320, and keeps both tabs reachable — the alternative
       * leaves the breadcrumb as the only way back to the list.
       */}
      <div className="container-page flex h-[var(--bar-height)] items-center gap-sm sm:gap-lg">
        <Wordmark />

        <nav className="flex gap-2xs" aria-label="Dashboard">
          {TABS.map((tab) => {
            const current = isCurrent(tab.href, pathname);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={current ? "page" : undefined}
                // `app.css`'s `.bar__nav a`: `--control` tall, and an
                // uncurrent tab takes the same ground on hover that the
                // current one holds permanently.
                //
                // Without its `white-space: nowrap`, which is the one line of
                // that rule that cannot come with it. The design hides this
                // nav below 60rem so its tabs never have to wrap; this header
                // keeps them, and on one line they take 168px where two tabs
                // and an account have 105px — the row needed 362px of a 320px
                // screen, and `overflow-x: clip` cut "Sign out" off silently.
                className={`inline-flex min-h-[var(--control)] items-center rounded-input px-sm text-sm font-[500] no-underline transition-colors ${
                  current
                    ? "bg-paper-3 text-ink"
                    : "text-muted hover:bg-paper-2 hover:text-ink"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-sm">
          {/* 32px on paper-3, per `app.css`'s `.avatar`. */}
          <span
            className="grid size-8 place-items-center rounded-pill bg-paper-3 text-xs font-[600] text-ink"
            aria-hidden="true"
          >
            {initials(MOCK_OWNER_DISPLAY_NAME)}
          </span>
          {/* The login goes below 40rem, as `app.css` drops it: the avatar
              already says whose account this is, and the row has tabs to fit. */}
          <span className="text-sm max-sm:hidden">{MOCK_OWNER_NAME}</span>
          {/*
           * Not a link and not disabled-but-underlined: there is no session to
           * end until Clerk arrives, and a control that looks live and does
           * nothing is worse than one that looks inert.
           */}
          <span className="text-sm whitespace-nowrap text-muted">Sign out</span>
        </div>
      </div>
    </header>
  );
};

/** Reads the path and hands it to the chrome. Must render inside Suspense. */
export const AppHeader = () => <AppHeaderChrome pathname={usePathname()} />;

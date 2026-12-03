"use client";

import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Wordmark } from "@/components/wordmark";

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
 * The signed-in header's markup, with the current tab and the account both
 * passed in rather than read. The design swaps the marketing header for this:
 * tabs, the account, and Sign out.
 *
 * The account arrives as a prop because the dashboard layout reads it
 * server-side with `currentUser()` — the design's own avatar and name, not
 * Clerk's `<UserButton />`, which §7 reserves for the sign-in screen. Sign out
 * is the one part that must be client-side, and it calls `useClerk()`.
 *
 * It is split from the read because `usePathname` is runtime data under
 * `cacheComponents`: on a static route Next knows the path at build time, but
 * a dynamic segment like `/dashboard/[id]` makes it unknowable, and the build
 * fails unless the read sits inside a Suspense boundary. Rendering this with
 * `pathname={null}` is that boundary's fallback, so the header is present from
 * the first paint with no tab marked yet, rather than a gap where it belongs.
 */
export type Account = { name: string };

export const AppHeaderChrome = ({
  pathname,
  account,
}: {
  pathname: string | null;
  /** Null while the boundary's fallback renders, or when nobody is signed in. */
  account: Account | null;
}) => {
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
          {account !== null && (
            <>
              {/* 32px on paper-3, per `app.css`'s `.avatar`. */}
              <span
                className="grid size-8 place-items-center rounded-pill bg-paper-3 text-xs font-[600] text-ink"
                aria-hidden="true"
              >
                {initials(account.name)}
              </span>
              {/* The name goes below 40rem, as `app.css` drops it: the avatar
                  already says whose account this is, and the row has tabs to
                  fit. */}
              <span className="text-sm max-sm:hidden">{account.name}</span>
            </>
          )}
          <SignOut />
        </div>
      </div>
    </header>
  );
};

/** Reads the path and hands it to the chrome. Must render inside Suspense. */
export const AppHeader = ({ account }: { account: Account | null }) => (
  <AppHeaderChrome pathname={usePathname()} account={account} />
);

/**
 * Sign out, as the design draws it rather than as Clerk's `<UserButton />`.
 *
 * `useClerk().signOut` and not `<SignOutButton>`, for one reason: the button
 * renders its own markup and this header has its own. The hook needs
 * `ClerkProvider`, which the dashboard layout supplies — and which the
 * homepage deliberately does not, so nothing on a recipient-facing page can
 * reach this.
 *
 * `redirectUrl` so signing out lands on the homepage rather than on a
 * dashboard that will immediately bounce the now-anonymous visitor.
 */
const SignOut = () => {
  const { signOut } = useClerk();

  return (
    <button
      type="button"
      onClick={() => void signOut({ redirectUrl: "/" })}
      className="text-sm whitespace-nowrap text-muted transition-colors hover:text-ink"
    >
      Sign out
    </button>
  );
};

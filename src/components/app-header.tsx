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
const isCurrent = (href: string, pathname: string) => {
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
 * The signed-in header. The design swaps the marketing one for this: tabs,
 * the account, and Sign out.
 *
 * There is no session until step 7, so the account shown is the mock owner and
 * Sign out goes nowhere. Clerk's own components replace both.
 */
export const AppHeader = () => {
  const pathname = usePathname();

  return (
    <header className="border-b border-rule bg-paper">
      <div className="container-page flex h-16 items-center gap-lg">
        <Wordmark />

        <nav className="flex gap-2xs" aria-label="Dashboard">
          {TABS.map((tab) => {
            const current = isCurrent(tab.href, pathname);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={current ? "page" : undefined}
                className={`rounded-input px-sm py-2xs text-sm no-underline ${
                  current ? "bg-paper-3 text-ink" : "text-muted"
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
          <span className="text-sm">{MOCK_OWNER_NAME}</span>
          {/*
           * Not a link and not disabled-but-underlined: there is no session to
           * end until Clerk arrives, and a control that looks live and does
           * nothing is worse than one that looks inert.
           */}
          <span className="text-sm text-muted">Sign out</span>
        </div>
      </div>
    </header>
  );
};

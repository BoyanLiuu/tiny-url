import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";

import { generalSans } from "@/app/fonts";
import { shortOrigin } from "@/lib/links/short-host";
import { Providers } from "@/app/providers";
import "./globals.css";

/**
 * `metadataBase` IS WHAT MAKES THE CARD WORK AT ALL. `og:image` must be an
 * absolute URL — a crawler on Slack's servers has no base to resolve `/og.png`
 * against — and without this Next emits a relative one and logs a warning
 * nobody reads.
 *
 * It comes from `shortOrigin()`, which is ONE SOURCE for the host rather than
 * a second literal here — but the comment this replaces also claimed it
 * "follows the deployment", and it does not. `shortOrigin()` answers the
 * SHORT-LINK DISPLAY host, which `short-host.ts` documents as a deliberately
 * separate question from the serving one, and with `NEXT_PUBLIC_SHORT_HOST`
 * unset it returns the production literal.
 *
 * So a preview deployment would advertise production's card, and a change to
 * the card could not be reviewed on the deployment containing it. Accepted
 * rather than fixed, for a reason specific to this project: there are NO
 * preview environment variables by decision, so previews build and fail at
 * runtime and are not a review surface anyway. If previews ever become
 * usable, this wants `VERCEL_ENV` to pick `VERCEL_URL` for them.
 *
 * `openGraph.images` and `twitter.images` ARE NOT LISTED HERE. Next's
 * `app/opengraph-image.tsx` file convention emits both, and naming them again
 * would be a second source of truth for the same URL — the thing that has
 * already gone wrong twice in this project.
 */
export const metadata: Metadata = {
  metadataBase: new URL(shortOrigin()),
  title: "tiny-url",
  description:
    "Short links that record when they were opened, never who opened them.",
  openGraph: {
    type: "website",
    siteName: "tiny-url",
    title: "Short links that remember when, not who",
    description:
      "Paste a long link, share the short one, and see when it’s opened. No cookies, and no IP addresses kept.",
    url: "/",
  },
  twitter: {
    /*
     * The large card, because the image is 1200×630 type rather than a logo.
     * `summary` would letterbox it into a square thumbnail and the headline
     * would be unreadable.
     */
    card: "summary_large_image",
    title: "Short links that remember when, not who",
    description:
      "Paste a long link, share the short one, and see when it’s opened. No cookies, and no IP addresses kept.",
  },
};

/**
 * The design's letterpress filter, for the one state it marks as settled — the
 * `Live` stamp on the hero's slip. It knocks holes in the ink with fractal
 * noise so the stock shows through, then lays a darker edge a half-pixel down
 * and right, which is what makes the type read as pressed in rather than
 * printed on.
 *
 * It lives in the root layout because `filter: url(#press)` resolves against
 * the current document and a reference to a missing filter does not degrade to
 * no filter — Chrome renders the element not at all. One copy at the root is
 * one thing to keep, instead of a stamp that vanishes on whichever page
 * forgets it.
 */
const PressFilter = () => (
  <svg
    width="0"
    height="0"
    aria-hidden="true"
    focusable="false"
    className="absolute"
  >
    <filter id="press" x="-10%" y="-20%" width="120%" height="140%">
      <feTurbulence
        type="fractalNoise"
        baseFrequency="1.4"
        numOctaves="1"
        seed="4"
        result="n"
      />
      <feComponentTransfer in="n" result="mask">
        <feFuncA type="discrete" tableValues="0 1 1 1 1 1 1" />
      </feComponentTransfer>
      <feComposite in="SourceGraphic" in2="mask" operator="in" result="ink" />
      <feOffset in="SourceAlpha" dx="0.5" dy="0.6" result="wall" />
      <feComposite in="wall" in2="SourceAlpha" operator="out" result="edge" />
      <feColorMatrix
        in="edge"
        type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.28 0"
        result="edgeInk"
      />
      <feMerge>
        <feMergeNode in="ink" />
        <feMergeNode in="edgeInk" />
      </feMerge>
    </filter>
  </svg>
);

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${generalSans.variable} ${GeistMono.variable}`}>
      {/*
       * NO `ClerkProvider` HERE, which is where `clerk init` put it.
       *
       * The provider loads Clerk's browser scripts from the Clerk instance's
       * own origin, so wherever it renders, that origin is fetched. At the root
       * it rendered on every route — including `/:slug`, the redirect that
       * serves recipients who will never have an account, and `/preview/:slug`,
       * which exists for people who do not trust the link they were sent.
       * Asking those visitors' browsers to contact an auth provider is the
       * opposite of what both pages are for.
       *
       * It lives in `sign-in/layout.tsx` and `sign-up/layout.tsx` instead —
       * the only two routes that render Clerk's own components. Nothing else
       * misses it: `auth()` and `currentUser()` from `@clerk/nextjs/server`
       * need no provider, so the dashboard reads its session server-side and
       * the app header prints the account as the design draws it rather than
       * as Clerk's `<UserButton />`. Same placement as cadence, for the same
       * reason.
       */}
      <body>
        <PressFilter />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";

import { generalSans } from "@/app/fonts";
import { Providers } from "@/app/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "tiny-url",
  description:
    "Short links that record when they were opened, never who opened them.",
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
      <body>
        <PressFilter />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

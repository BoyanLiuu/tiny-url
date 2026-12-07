import { readFile } from "node:fs/promises";
import path from "node:path";

import { ImageResponse } from "next/og";

/**
 * The card a link to the PRODUCT unfurls as, in Slack, iMessage and the rest.
 * Picked up by Next's `app/opengraph-image.*` file convention: nothing imports
 * this, the filename is the API, and Next emits the `og:image` and
 * `twitter:image` tags for it.
 *
 * NOT FOR SHORT LINKS, AND THAT IS NOT AN OVERSIGHT. `/:slug` answers 302 with
 * a ZERO-BYTE BODY — measured — so a crawler has nothing to read and follows
 * the redirect instead, arriving at the destination and showing ITS card. A
 * share of `tinyl.vercel.app/code-source` unfurls as "tiny-url/README.md at
 * main · BoyanLiuu/tiny-url", which is GitHub's own `og:title` and exactly what
 * the person sharing it wants. Metadata on the redirect would never be seen,
 * and if it somehow were it would be worse: our card in place of the thing
 * someone was actually linking to.
 *
 * So this exists for one case — somebody linking to tiny-url itself.
 *
 * GENERATED RATHER THAN COMMITTED, for a licence reason rather than a taste
 * one. General Sans is fetched by `pnpm fonts` and deliberately not in the
 * repository: its licence permits self-hosting but not redistribution. `build`
 * runs `pnpm fonts` first, so the file is on disk by the time this renders, and
 * no `.png` of the typeface needs to live in git either.
 */

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/*
 * Hex rather than the `oklch()` tokens in `globals.css`. An OG image goes
 * through Satori and not the CSS engine, which is the same reason `icon.svg`
 * carries hex — and the same trap: the first version of that file named the
 * custom properties and was silently malformed.
 */
const PAPER = "#f8f4f1";
const INK = "#1d1614";
const MUTED = "#6b625d";
const ACCENT = "#b4472f";

/*
 * READ AT MODULE SCOPE, NOT PER REQUEST, AND THAT IS WHAT MAKES THIS CACHEABLE.
 *
 * With the `readFile` inside the handler the route built as `ƒ (Dynamic)` with
 * `cache-control: public, max-age=0, must-revalidate` — measured, against
 * `/apple-icon` which is `○ (Static)` and serves `x-nextjs-cache: HIT`. So
 * nothing cached the PNG and every unfurl rasterised through Satori in a
 * function that can be cold.
 *
 * I had dismissed that as "57ms, not worth chasing". That measurement was
 * taken against a WARM local dev server, which is the same mistake step 11's
 * warm numbers nearly led me into: a cold function on this deployment was
 * measured at ~1.1 SECONDS. Slack and iMessage time out on slow unfurls, so an
 * expensive card is a card that sometimes does not appear at all.
 *
 * A module-scope read runs once when the module initialises — at build, for a
 * prerendered route — rather than on every request, which leaves the handler
 * pure and lets Next prerender it.
 */
const fontDir = path.join(process.cwd(), "src/assets/fonts/general-sans");

const [medium, semibold] = await Promise.all([
  readFile(path.join(fontDir, "GeneralSans-500.ttf")),
  readFile(path.join(fontDir, "GeneralSans-600.ttf")),
]);

/**
 * The card's text, for `og:image:alt`.
 *
 * Next emits it from this export and nothing else does. The card is almost
 * entirely type, so there is a real description to lose — a screen reader on a
 * platform that renders the alt gets the headline rather than "image".
 */
export const alt =
  "tiny-url — short links that remember when, not who. Paste a long link, share the short one, and see when it is opened. No cookies, and no IP addresses kept.";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: PAPER,
        padding: "72px 80px",
        fontFamily: "General Sans",
      }}
    >
      {/* The wordmark, as `icon.svg` draws it: a rounded square with one bar. */}
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <svg width="44" height="44" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="8" fill={INK} />
          <rect
            x="9"
            y="14.75"
            width="14"
            height="2.5"
            rx="1.25"
            fill={PAPER}
          />
        </svg>
        <div style={{ fontSize: 34, fontWeight: 600, color: INK }}>
          tiny-url
        </div>
      </div>

      {/*
       * The homepage's own h1, not a slogan written for this image. A card
       * that promises something the page does not say is how a share becomes
       * a disappointment.
       */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 24,
          maxWidth: 900,
        }}
      >
        <div
          style={{
            fontSize: 84,
            fontWeight: 600,
            lineHeight: 1.04,
            letterSpacing: "-0.03em",
            color: INK,
          }}
        >
          Short links that remember when, not who.
        </div>
        <div style={{ fontSize: 32, color: MUTED, lineHeight: 1.3 }}>
          Paste a long link, share the short one, and see when it’s opened.
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{ fontSize: 26, color: ACCENT, fontWeight: 600 }}>
          No cookies. No IP addresses kept.
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "General Sans", data: medium, weight: 500, style: "normal" },
        { name: "General Sans", data: semibold, weight: 600, style: "normal" },
      ],
    },
  );
}

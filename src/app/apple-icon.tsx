import { ImageResponse } from "next/og";

/**
 * The icon iOS uses when someone adds the site to their home screen, and what
 * iMessage shows beside a link. Next's `app/apple-icon.*` file convention —
 * nothing imports this, the filename is the API.
 *
 * A PNG RATHER THAN THE EXISTING `icon.svg`, because Safari's touch icon does
 * not accept SVG. Without this, iOS falls back to a screenshot of the page,
 * which at icon size is an unreadable grey rectangle.
 *
 * 180×180 is the size iOS asks for; it downscales for the smaller slots and
 * does not upscale, so this is the one worth providing.
 *
 * NO `prefers-color-scheme` BRANCH, unlike `icon.svg`. That file inverts for a
 * dark tab bar because browser chrome follows the system theme; a home-screen
 * icon is composited on the user's wallpaper and is always the same image, so
 * a dark variant would simply never be chosen.
 *
 * NO ROUNDED CORNERS EITHER. iOS masks the icon itself, so a radius drawn here
 * is clipped twice and reads as a thin light seam around the edge.
 */

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const PAPER = "#f8f4f1";
const INK = "#1d1614";

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: INK,
      }}
    >
      {/*
       * The same bar as `icon.svg`, scaled: 14 of 32 units wide becomes 79 of
       * 180, and 2.5 becomes 14. Solid, for the reason that file records —
       * the wordmark's outline renders as a hairline at icon size and the
       * mark reads as a smudge.
       */}
      <div
        style={{
          width: 79,
          height: 14,
          borderRadius: 7,
          background: PAPER,
        }}
      />
    </div>,
    size,
  );
}

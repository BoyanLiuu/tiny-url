import { toString as qrToString } from "qrcode";

/**
 * The QR code for a short link. Plan capability: *"Creator can get a QR code
 * for a link, without signing in."*
 *
 * SERVER-SIDE SVG, which the plan specifies and which is the whole reason this
 * is a module rather than a component: `qrcode` is a renderer, and generating
 * in the browser would ship it to everyone who loads the homepage to produce a
 * picture that never changes once the link exists. The create response carries
 * the markup instead.
 *
 * SVG rather than a data-URI PNG for the same reason the favicon is SVG: it
 * scales to whatever the card gives it, it compresses as text, and a reader
 * who wants it bigger loses nothing. A PNG would have to pick a size here.
 *
 * NO ERROR CORRECTION ABOVE THE DEFAULT. `qrcode`'s default is level M, which
 * recovers from about 15% damage — right for a code on a screen, where nothing
 * is damaged. The higher levels buy robustness for print by making the code
 * denser, and a denser code is harder for a phone to read off a screen at the
 * size this card gives it.
 */

/** Matches the design's ink, so the code belongs to the card it sits on. */
const INK = "#1d1614";
const PAPER = "#f8f4f1";

export const qrSvgFor = async (url: string): Promise<string> => {
  const svg = await qrToString(url, {
    type: "svg",
    // The quiet zone the spec requires. `qrcode` defaults to 4 modules; less
    // than that and scanners struggle to find the code's edges against a
    // busy background, which the rotated card qualifies as.
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: INK, light: PAPER },
  });

  /*
   * `qrcode` emits a fixed `width`/`height` in its SVG. Stripped, so the code
   * is sized by the box it lands in rather than overriding it — the card is
   * responsive and a hard-coded 256px would push past it on a phone.
   *
   * `viewBox` is left alone: it is what makes the scaling work.
   */
  return svg
    .replace(/\s(width|height)="[^"]*"/g, "")
    .replace(
      "<svg",
      '<svg role="img" aria-label="QR code for this short link"',
    );
};

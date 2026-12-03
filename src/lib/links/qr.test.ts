import { describe, expect, it } from "vitest";

import { qrSvgFor } from "@/lib/links/qr";

describe("qrSvgFor", () => {
  it("produces an SVG that scales to its box rather than fixing a size", async () => {
    /*
     * The `viewBox` is what makes it scale to whatever box the card gives it,
     * so it has to be there.
     *
     * This test used to also assert that `width` and `height` had been
     * STRIPPED, next to code that stripped them — and `qrcode` never emits
     * either unless the `width` option is set, so both the regex and the
     * assertions were theatre. Removed together.
     */
    const svg = await qrSvgFor("https://tiny-url.vercel.app/Xk3pQ9a");

    expect(svg).toContain("<svg");
    expect(svg).toContain("viewBox=");
  });

  it("leaves the spec's four-module quiet zone around the code", async () => {
    /*
     * Measured, because the value was wrong and nothing said so: a 25-module
     * code with a 4-module margin on each side is a 33-unit viewBox. It sat at
     * 2 for a while under a comment claiming 4 — and too little quiet zone is
     * exactly the scanning failure the comment warned about, on a card the
     * design rotates.
     */
    const svg = await qrSvgFor("https://tiny-url.vercel.app/Xk3pQ9a");
    const side = Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1] ?? 0);

    // A version-2 code is 25 modules; 25 + 4 + 4 = 33.
    expect(side).toBe(33);
  });

  it("carries a label, since a QR code is an image with no alt text of its own", async () => {
    const svg = await qrSvgFor("https://tiny-url.vercel.app/Xk3pQ9a");

    expect(svg).toContain('role="img"');
    expect(svg).toContain("QR code for this short link");
  });

  it("uses the design's ink and paper rather than pure black and white", async () => {
    const svg = await qrSvgFor("https://tiny-url.vercel.app/Xk3pQ9a");

    expect(svg).toContain("#1d1614");
    expect(svg).toContain("#f8f4f1");
  });

  it("encodes the url it was given, not something near it", async () => {
    /*
     * The one property that actually matters and the one a visual check cannot
     * make: two different links must not produce the same code, and a longer
     * url must produce a denser one. Decoding the matrix would need a reader;
     * comparing is enough to catch the mistake worth catching — a function
     * that ignores its argument.
     */
    const a = await qrSvgFor("https://tiny-url.vercel.app/aaaaaaa");
    const b = await qrSvgFor("https://tiny-url.vercel.app/bbbbbbb");
    expect(a).not.toBe(b);

    // Same input, same output: nothing random in here.
    expect(await qrSvgFor("https://tiny-url.vercel.app/aaaaaaa")).toBe(a);
  });

  it("grows the matrix for a longer url", async () => {
    // Guards against a version pinned so low that a long address silently
    // overflows what the code can hold.
    const short = await qrSvgFor("https://t.co/a");
    const long = await qrSvgFor(
      `https://tiny-url.vercel.app/${"x".repeat(32)}`,
    );

    const viewBoxOf = (svg: string) =>
      Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1] ?? 0);

    expect(viewBoxOf(long)).toBeGreaterThan(viewBoxOf(short));
  });
});

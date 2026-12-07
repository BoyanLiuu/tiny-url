/**
 * Fetches General Sans from Fontshare into src/assets/fonts/general-sans/
 * (git-ignored), once.
 *
 * General Sans's licence (ITF Free Font License) allows self-hosting it for
 * this app but not making the files available through a repository, so they
 * are downloaded before `dev` and `build` rather than committed. next/font/local
 * then serves them from this app, so no font request goes to a third-party
 * host at runtime.
 *
 * Weights are the ones the design file actually uses — see hallmark/app.css:
 * 400 body, 500 for most UI text, 600 for display.
 *
 * Geist Mono is not here: it comes from the `geist` package, which ships the
 * files, so it needs no download.
 */
import { access, mkdir, writeFile } from "node:fs/promises";

const WEIGHTS = [400, 500, 600];
const dir = new URL("../src/assets/fonts/general-sans/", import.meta.url);
const fileFor = (weight) => new URL(`GeneralSans-${weight}.woff2`, dir);

/*
 * THE SAME FACES AGAIN AS TRUETYPE, FOR SATORI AND NOTHING ELSE.
 *
 * `app/opengraph-image.tsx` renders the share card through Satori, which
 * CANNOT READ WOFF2 — measured, it fails with "Unsupported OpenType signature
 * wOF2" and the route answers 500, so the card silently does not appear. The
 * browser wants WOFF2 and Satori wants TrueType, and Fontshare's stylesheet
 * lists both, so both are taken from the one request.
 *
 * Only the two weights the card uses: a TTF is several times the size of its
 * WOFF2 and nothing else reads these.
 */
const TTF_WEIGHTS = [500, 600];
const ttfFor = (weight) => new URL(`GeneralSans-${weight}.ttf`, dir);

const exists = (url) =>
  access(url).then(
    () => true,
    () => false,
  );

/*
 * THE TTFs COUNT TOWARDS "ALREADY HAVE THEM", which they did not when they
 * were added. The check only looked at the WOFF2s, so on a machine that had
 * run this before, the script exited before reaching the TrueType download and
 * reported success having fetched nothing — leaving the share card to fail at
 * render time with a font Satori cannot read.
 */
const have = await Promise.all([
  ...WEIGHTS.map((weight) => exists(fileFor(weight))),
  ...TTF_WEIGHTS.map((weight) => exists(ttfFor(weight))),
]);
if (have.every(Boolean)) process.exit(0);

const fail = (reason) => {
  console.error(
    `Couldn't fetch General Sans from Fontshare (${reason}).\n` +
      "It is downloaded once into src/assets/fonts/general-sans/; connect to the internet and run `pnpm fonts`.",
  );
  process.exit(1);
};

const cssUrl = `https://api.fontshare.com/v2/css?f[]=general-sans@${WEIGHTS.join(",")}&display=swap`;
const cssResponse = await fetch(cssUrl).catch((error) => fail(error.message));
if (!cssResponse.ok) fail(`HTTP ${cssResponse.status} for the stylesheet`);
const css = await cssResponse.text();

// One @font-face per weight; take its WOFF2 and its TrueType source.
const faces = new Map();
const ttfFaces = new Map();
const absolute = (src) => (src.startsWith("//") ? `https:${src}` : src);
for (const block of css.split("@font-face").slice(1)) {
  const weight = Number(block.match(/font-weight:\s*(\d+)/)?.[1]);
  if (!weight) continue;
  const woff2 = block.match(/url\('([^']+\.woff2)'\)/)?.[1];
  const ttf = block.match(/url\('([^']+\.ttf)'\)/)?.[1];
  if (woff2) faces.set(weight, absolute(woff2));
  if (ttf) ttfFaces.set(weight, absolute(ttf));
}

await mkdir(dir, { recursive: true });
for (const weight of WEIGHTS) {
  /*
   * GUARDED PER FILE, like the TrueType loop below. Without this, the common
   * upgrade path — WOFF2s already on disk, TTFs newly added — fell through the
   * early exit and refetched ~69KB it already had, and a CDN hiccup on one of
   * those redundant requests would abort `dev` or `build` over files that were
   * already correct.
   */
  if (await exists(fileFor(weight))) continue;
  const src = faces.get(weight);
  if (!src) fail(`no WOFF2 for weight ${weight}`);
  const response = await fetch(src).catch((error) => fail(error.message));
  if (!response.ok) fail(`HTTP ${response.status} for weight ${weight}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // A WOFF2 file starts with "wOF2"; anything else is an error page.
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "wOF2")
    fail(`weight ${weight} is not WOFF2`);
  await writeFile(fileFor(weight), bytes);
  console.log(`General Sans ${weight}: ${bytes.length} bytes`);
}

for (const weight of TTF_WEIGHTS) {
  if (await exists(ttfFor(weight))) continue;
  const src = ttfFaces.get(weight);
  if (!src) fail(`no TrueType for weight ${weight}`);
  const response = await fetch(src).catch((error) => fail(error.message));
  if (!response.ok) fail(`HTTP ${response.status} for TTF weight ${weight}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  /*
   * A TrueType file starts with 0x00010000, or "true" on some Apple builds.
   * Checked for the same reason the WOFF2 signature is: a CDN error page is a
   * 200 with HTML in it, and writing that to a .ttf produces a font Satori
   * rejects at render time rather than a download that failed.
   */
  const sig = [...bytes.slice(0, 4)];
  const isTtf =
    (sig[0] === 0 && sig[1] === 1 && sig[2] === 0 && sig[3] === 0) ||
    String.fromCharCode(...sig) === "true";
  if (!isTtf) fail(`TTF weight ${weight} is not TrueType`);
  await writeFile(ttfFor(weight), bytes);
  console.log(`General Sans ${weight} (ttf): ${bytes.length} bytes`);
}

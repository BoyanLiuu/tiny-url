/**
 * The host this deployment's short links are on, for code that runs in the
 * BROWSER. ARCHITECTURE §4.
 *
 * WHY THIS EXISTS AT ALL: `ownHost()` next door answers the same question for
 * the server, and seven of the nine components that display a short link are
 * client components — `process.env` is not there, so they cannot call it. They
 * imported `MOCK_HOST` from `lib/api/mock.ts` instead, which is the literal
 * string `"tiny-url.vercel.app"`.
 *
 * That was wrong everywhere except one deployment, and wrong in a way nothing
 * would report: the create endpoint builds its short URL from
 * `request.nextUrl.origin` and is right in every environment, so the same app
 * answered `http://localhost:3101/abc` to a shorten and then displayed
 * `tiny-url.vercel.app/abc` for the same link in the dashboard.
 *
 * `NEXT_PUBLIC_` IS WHAT MAKES IT READABLE IN THE BROWSER — Next inlines those
 * at build time, and it is the same variable `ownHost()` reads first.
 * `VERCEL_PROJECT_PRODUCTION_URL` cannot be used here: it is not a
 * `NEXT_PUBLIC_` variable.
 *
 * THE TWO READERS AGREE ONLY WHEN THE VARIABLE IS SET, which an earlier
 * version of this comment overstated. Unset, `ownHost()` falls through to
 * `VERCEL_PROJECT_PRODUCTION_URL` and this falls through to the literal below
 * — so on a deployment whose production host is not `tiny-url.vercel.app`,
 * setting the variable is what keeps them in step. That is the one case it is
 * actually for.
 *
 * THERE ARE NOW THREE ANSWERS TO "WHAT HOST ARE WE ON", and they are three
 * different questions rather than a mess to tidy:
 *
 *   - `request.nextUrl.origin`, for the URL a create RETURNS. The address
 *     this particular request arrived on, forwarded host included — see the
 *     create route's comment, which is explicit that this is not `ownHost()`'s
 *     job.
 *   - `ownHost()`, for §4's self-reference check. The deployment's IDENTITY,
 *     which is why it prefers the production domain even on a preview.
 *   - this, for what the browser DISPLAYS beside a stored link.
 *
 * They can disagree: a custom domain reached through the `vercel.app` alias
 * gives a create response on one host and a dashboard display on the other.
 * Both resolve — same deployment, same rows — so the cost is two working
 * addresses for one link rather than a broken one. Collapsing them would mean
 * handing the request's origin to client components, which is the hydration
 * problem below.
 *
 * NO `window.location` FALLBACK, deliberately. It would be exactly right in
 * the browser and absent during the prerender, so the shell and the hydrated
 * render would disagree — a hydration mismatch, and a visible flash of the
 * wrong host on the page whose whole job is to show the right one.
 */

/**
 * Development's default, so a fresh clone is correct with no configuration.
 * Matches the port in `package.json`'s `dev` script.
 */
const DEV_HOST = "localhost:3101";

/**
 * Production's default.
 *
 * A LITERAL, AND THEREFORE THE SAME SHAPE OF RISK `MOCK_HOST` WAS — it is
 * right for this deployment and nothing connects it to where the app runs.
 * THAT RISK CAME TRUE WITHIN MINUTES OF THE FIRST DEPLOY: `tiny-url.vercel.app`
 * was taken, Vercel assigned `tiny-url-taupe.vercel.app`, and the live
 * homepage rendered the wrong host ten times — every displayed and copied link
 * pointing somewhere that does not serve them, and §4's self-reference guard
 * comparing against a host that is not ours. The project was renamed to
 * `tinyl` and `NEXT_PUBLIC_SHORT_HOST` is now set in production, which is what
 * actually answers this question; the literal is only the floor. It
 * is a fallback rather than the answer: `NEXT_PUBLIC_SHORT_HOST` overrides it,
 * and a deployment on any other host has to set that. Kept because the
 * alternative is a build that fails until an environment variable is set,
 * which is a worse first experience than a correct default for the one host
 * this project actually deploys to.
 */
const FALLBACK_HOST = "tinyl.vercel.app";

/**
 * A configured value reduced to a bare host.
 *
 * STRIPS A SCHEME AND A TRAILING SLASH, because the variable is named for a
 * HOST and will be handed a URL — it is the natural thing to paste. Without
 * this, `NEXT_PUBLIC_SHORT_HOST="https://tiny.example"` produced
 * `https://https://tiny.example/<slug>` in every displayed link and every
 * clipboard write, and the test that claimed to catch it passed a bare host so
 * it never could.
 *
 * It matters beyond the display, too: `ownHost()` reads the same variable and
 * compares it against a destination's host to refuse a link that points back
 * here. A value carrying `https://` never matches any host, so §4's
 * self-reference guard would be silently off — the loop it exists to prevent,
 * reachable because of a scheme someone pasted.
 */
export const normaliseHost = (raw: string | undefined): string | null => {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  const host = trimmed
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .trim();

  return host === "" ? null : host;
};

/**
 * The bare host, with no scheme — what the design prints beside a slug.
 *
 * Read per call rather than cached. `NEXT_PUBLIC_` values are inlined
 * constants in the browser so there is nothing to re-read there, and reading
 * per call is what lets a test set the variable. (An earlier comment here
 * claimed module scope, which it never was.)
 */
export const shortHost = (): string => {
  const configured = normaliseHost(process.env.NEXT_PUBLIC_SHORT_HOST);
  if (configured !== null) return configured;

  return process.env.NODE_ENV === "development" ? DEV_HOST : FALLBACK_HOST;
};

/**
 * The full origin, for a link or a clipboard write.
 *
 * `http` FOR LOCALHOST AND `https` EVERYWHERE ELSE, which the hardcoded
 * `https://${MOCK_HOST}` could not express. A copy button that hands you
 * `https://localhost:3101/abc` gives you an address that does not answer, and
 * that was the bug a reader would actually hit first.
 */
export const shortOrigin = (): string => {
  const host = shortHost();
  const scheme = host.startsWith("localhost") ? "http" : "https";
  return `${scheme}://${host}`;
};

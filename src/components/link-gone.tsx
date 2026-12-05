import NextLink from "next/link";

import { EndedOn } from "@/components/ended-on";
import { shortHost } from "@/lib/links/short-host";
import { showableExpiry } from "@/lib/links/validate";

/**
 * The pages a visitor sees instead of a redirect, sharing one sheet.
 *
 *  - **404, never here.** The slug was never issued, or it was hard-deleted —
 *    §3 says a deleted link reads as though it never existed, because there is
 *    no longer an owner who could have switched it off.
 *  - **410, was here and is gone.** It existed and its owner ended it.
 *  - **200, a preview.** The recipient asked where the link goes, by appending
 *    `+`, rather than following it.
 *
 * The design draws three reasons for the 410. Two ship: a date, and paused.
 * The click limit went with `max_clicks`. It draws NO preview screen — none of
 * its 25 — so that one is built to this sheet rather than to a comp.
 */

export const LinkNotFound = ({ slug }: { slug?: string }) => (
  <Sheet title="There’s no link at this address" slug={slug}>
    <p className="max-w-[48ch] text-sm text-ink-2">
      Check it for a typo. Short addresses care about capitals, so{" "}
      <span className="font-outlier">Xk3pQ9a</span> and{" "}
      <span className="font-outlier">xk3pq9a</span> are two different links.
    </p>
  </Sheet>
);

export const LinkEnded = ({
  slug,
  reason,
  expiresAt,
}: {
  slug?: string;
  /**
   * `unknown` is for the streamed page's shell, which has not read the query
   * yet: it renders the heading and the way out, and leaves the reason line to
   * the body rather than guessing at one and changing its mind.
   */
  reason: "date" | "paused" | "unknown";
  expiresAt?: string | null;
}) => {
  // Read rather than trusted, even though the page validates too: this is a
  // server component, and an unreadable date here is a `RangeError` that takes
  // the whole page down rather than one sentence losing its date.
  //
  // Checked, not converted: `EndedOn` prints a calendar day and an instant
  // differently, and only it knows where the reader is.
  const stopped = showableExpiry(expiresAt);

  return (
    <Sheet title="This link has ended" slug={slug}>
      {reason !== "unknown" && (
        <p className="text-sm">
          {reason === "paused" ? (
            "Its owner has paused it for now."
          ) : stopped === null ? (
            "Its owner set it to stop."
          ) : (
            <>
              Its owner set it to stop on <EndedOn expiresAt={stopped} />.
            </>
          )}
        </p>
      )}
      <p className="max-w-[48ch] text-sm text-ink-2">
        The page it led to may still be there. Ask whoever shared it for a new
        link.
      </p>
    </Sheet>
  );
};

const Sheet = ({
  title,
  slug,
  children,
  action,
}: {
  title: string;
  slug?: string;
  children: React.ReactNode;
  /**
   * The sheet's one primary action. Defaults to the way out of a dead end,
   * which is what the 404 and the two 410s want. The preview overrides it:
   * there, the recipient's action is to continue, and leaving "Shorten a link"
   * as the ink button would make the page's own subject the secondary choice.
   */
  action?: React.ReactNode;
}) => (
  // `app.css`'s own numbers for `.sheet-screen` and `.sheet`: the screen is the
  // viewport less the 64px bar, the sheet is 34rem, and the heading is `4xl`
  // over 16ch — not the `display` size the base layer gives an `h1`, which
  // renders this a third smaller than drawn.
  <main className="container-page grid min-h-[calc(100dvh-var(--bar-height))] place-items-center py-2xl">
    <div className="flex w-full max-w-[34rem] flex-col items-start gap-md px-xl">
      <h1 className="max-w-[16ch] text-4xl">{title}</h1>

      {slug !== undefined && (
        <p className="font-outlier text-sm break-all text-muted">
          {shortHost()}/{slug}
        </p>
      )}

      {children}

      {action ?? (
        <NextLink href="/" className="btn-ink w-fit no-underline">
          Shorten a link
        </NextLink>
      )}
    </div>
  </main>
);

/**
 * Where a link goes, shown instead of going there.
 *
 * The capability: *"Recipient can preview where a link goes before following
 * it, by appending `+` to the URL."* A short link is opaque, and this project
 * checks a destination against Safe Browsing only when the link is CREATED —
 * it can be edited afterwards, or rot into something hostile, and nothing
 * re-checks. This is the recipient's only look before stepping.
 *
 * THE HOST IS THE HEADLINE, not the full address. `evil.example` buried in the
 * middle of a long URL is exactly what someone checking a link needs to see,
 * and `new URL().host` is the browser's own parse rather than our guess at
 * where the authority ends. The whole address is printed underneath for
 * anyone who wants to read the path too.
 *
 * CONTINUE GOES THROUGH THE SHORT LINK, not straight to the destination.
 * That is what makes the sentence above it true: the copy promises that
 * following this button counts as a click, and a direct `href` to the
 * destination would skip `GET /:slug` entirely — no 302, no row, and a page
 * of ours telling the visitor otherwise. It also means the guards run again,
 * so a link paused in the seconds since this page rendered is not followed.
 *
 * A PLAIN ANCHOR, NEVER `next/link`, and this one cost a click to learn.
 * `next/link` prefetches on viewport in production, so simply opening the
 * preview issued a GET to the route handler, `after(recordClick)` ran, and
 * looking recorded a click — the exact promise this page makes, broken worse
 * than the bug it replaced. Measured in a real browser against a production
 * build, which is also the lesson: viewport prefetch is disabled in dev, so
 * the first check could not have seen it.
 *
 * A client-side navigation to a route handler is meaningless anyway — this
 * link leaves the app, which is why `short-link-card.tsx` uses a plain anchor
 * for the same address.
 *
 * `rel="nofollow noreferrer"` stays: this page is not a recommendation and
 * should pass no ranking, and the destination has no business learning which
 * short link sent someone.
 */
export const LinkPreview = ({
  slug,
  destinationUrl,
}: {
  slug: string;
  destinationUrl: string;
}) => {
  const host = hostOf(destinationUrl);

  return (
    <Sheet
      title="This link goes to"
      slug={slug}
      action={
        <a
          href={`/${slug}`}
          rel="nofollow noreferrer"
          className="btn-ink w-fit no-underline"
        >
          Continue to the site
        </a>
      }
    >
      {host !== null && (
        <p className="max-w-full font-outlier text-2xl break-all text-print">
          {host}
        </p>
      )}

      <p className="max-w-full font-outlier text-xs break-all text-muted">
        {destinationUrl}
      </p>

      <p className="max-w-[48ch] text-sm text-ink-2">
        Looking is not a visit — this did not count as a click, and the owner
        sees nothing. Following the link below does.
      </p>
    </Sheet>
  );
};

/**
 * The destination's host, or null if it will not parse.
 *
 * Nothing stores an unparseable destination — `assertValidDestination` is what
 * every write goes through — but this page prints what the database holds, and
 * a page that throws is a worse answer than one that shows the full address
 * and no headline.
 */
const hostOf = (raw: string): string | null => {
  try {
    return new URL(raw).host;
  } catch {
    return null;
  }
};

/**
 * The preview's shell, shown while the lookup is in flight.
 *
 * Under `cacheComponents` a Suspense fallback IS the prerendered shell, so it
 * is what every visitor sees first — which rules out any of the three answers
 * above it. `LinkNotFound` was the first fallback here and meant every
 * preview, valid ones included, opened by saying the link did not exist.
 *
 * The heading alone is the only thing true while the answer is unknown. No
 * action either: there is nothing to continue to yet, and a button that
 * appears and then changes where it points is worse than one that arrives.
 */
export const LinkPreviewPending = () => (
  <Sheet title="This link goes to" action={<span />}>
    <p className="max-w-[48ch] text-sm text-muted">Looking it up…</p>
  </Sheet>
);

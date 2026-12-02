import NextLink from "next/link";

import { EndedOn } from "@/components/ended-on";
import { MOCK_HOST } from "@/lib/api/mock";
import { showableExpiry } from "@/lib/links/validate";

/**
 * The two pages a visitor sees instead of a redirect, and the distinction §5
 * makes between them is the whole reason there are two:
 *
 *  - **404, never here.** The slug was never issued, or it was hard-deleted —
 *    §3 says a deleted link reads as though it never existed, because there is
 *    no longer an owner who could have switched it off.
 *  - **410, was here and is gone.** It existed and its owner ended it.
 *
 * The design draws three reasons for the 410. Two ship: a date, and paused.
 * The click limit went with `max_clicks`.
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
}: {
  title: string;
  slug?: string;
  children: React.ReactNode;
}) => (
  // `app.css`'s own numbers for `.sheet-screen` and `.sheet`: the screen is the
  // viewport less the 64px bar, the sheet is 34rem, and the heading is `4xl`
  // over 16ch — not the `display` size the base layer gives an `h1`, which
  // renders this a third smaller than drawn.
  <main className="container-page grid min-h-[calc(100dvh-4rem)] place-items-center py-2xl">
    <div className="flex w-full max-w-[34rem] flex-col items-start gap-md px-xl">
      <h1 className="max-w-[16ch] text-4xl">{title}</h1>

      {slug !== undefined && (
        <p className="font-outlier text-sm break-all text-muted">
          {MOCK_HOST}/{slug}
        </p>
      )}

      {children}

      <NextLink
        href="/"
        className="w-fit rounded-input bg-ink px-lg py-sm text-sm text-cotton no-underline"
      >
        Shorten a link
      </NextLink>
    </div>
  </main>
);

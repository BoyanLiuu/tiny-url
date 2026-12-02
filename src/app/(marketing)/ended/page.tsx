import { Suspense } from "react";

import { LinkEnded } from "@/components/link-gone";
import { isSlugShaped, showableExpiry } from "@/lib/links/validate";

export const metadata = { title: "This link has ended · tiny-url" };

/**
 * The 410 page. A route of its own for now so the state is reachable while
 * there is no redirect to produce it — step 5 serves this body with a real 410
 * status from the slug handler, which a page cannot set.
 *
 * `reason` and `until` come from the query string only because nothing else
 * can supply them yet.
 *
 * The body is behind a Suspense boundary because `cacheComponents` is on:
 * reading `searchParams` is runtime data, and without a boundary the build
 * cannot prerender a shell and fails the whole route. The header is outside
 * it, so the page is never blank while the body resolves.
 */
export default function EndedPage({ searchParams }: PageProps<"/ended">) {
  return (
    <>
      {/*
       * The fallback carries no reason, because it does not know one yet —
       * `reason="date"` renders "set it to stop", which a paused link's
       * visitor would read for a frame before it changed its mind.
       */}
      <Suspense fallback={<LinkEnded reason="unknown" />}>
        <EndedBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Exported for its own test: everything this reads arrived in a URL a stranger
 * could have written, and that is the part worth holding — a crash and a
 * spoofable address both came from here.
 */
export const EndedBody = async ({
  searchParams,
}: {
  searchParams: PageProps<"/ended">["searchParams"];
}) => {
  const params = await searchParams;
  const reason = params.reason === "paused" ? "paused" : "date";
  // Shaped like a slug or not shown at all. It is printed as this app's own
  // address, and `until` beside it is already distrusted for the same reason:
  // everything here arrived in a URL a stranger could have written.
  const slug = isSlugShaped(params.slug) ? params.slug : undefined;

  // `until` is whatever a hand-typed URL carries, so it is read rather than
  // trusted: anything that is not a date — a word, or 31 February — answers
  // false and the sentence simply has no date. Formatting an unreadable one
  // threw `RangeError` and took the page with it.
  //
  // Passed on as written rather than converted here. A bare `2026-10-31` is a
  // day and prints as one with no zone involved; an instant, which is what
  // step 5 will pass from `expires_at`, is printed where the reader is. This
  // page runs at UTC and is the wrong place to decide either.
  const until = showableExpiry(params.until);

  return <LinkEnded slug={slug} reason={reason} expiresAt={until} />;
};

import { Suspense } from "react";

import {
  LinkEnded,
  LinkNotFound,
  LinkPreview,
  LinkPreviewPending,
} from "@/components/link-gone";
import { db } from "@/lib/db/client";
import { findRedirectTarget } from "@/lib/links/lookup";
import { couldBeSlug, decideRedirect } from "@/lib/redirect";

export const metadata = { title: "Where this link goes · tiny-url" };

/**
 * `/preview/:slug` — where a link goes, shown instead of going there.
 *
 * Reached by appending `+` to a short link; `app/[slug]/route.ts` redirects
 * `/launch+` here. A page rather than a body the handler fetches, because
 * unlike the 404 and the two 410s this state needs no special status — 200 is
 * the right answer to "show me where this goes".
 *
 * IT DOES ITS OWN LOOKUP, AND THAT IS THE POINT. Handing it the destination in
 * a query string would make `/preview?to=anywhere` a page on our own domain
 * vouching for an address we never issued — which is precisely the trust this
 * page exists to supply, handed to whoever can write a URL.
 *
 * IT RUNS THE SAME GUARDS. A paused or expired link previews as ended, not as
 * a destination someone could reach: showing where a dead link used to point,
 * with a button to follow it, would be a worse answer than the 410.
 *
 * NO CLICK IS RECORDED, by there being no write here at all rather than by a
 * flag. `countsAsClick` in `redirect.ts` states the rule for step 11's edge
 * caller, which will have both paths in one place; this page simply never
 * writes.
 */
export default function PreviewPage({ params }: PageProps<"/preview/[slug]">) {
  return (
    /*
     * `cacheComponents` is on and this reads a dynamic segment and the
     * database, so the body is runtime data and needs a boundary with a
     * fallback — and THE FALLBACK IS THE PRERENDERED SHELL, which is what
     * every visitor sees first.
     *
     * So it must not be `<LinkNotFound />`, which it was: every preview,
     * including every valid one, first painted "There's no link at this
     * address" and then changed its mind. `/ended` avoids the same trap with
     * `reason="unknown"`; here the neutral shell is the sheet's heading over
     * nothing, which is true while the answer is still unknown.
     */
    <Suspense fallback={<LinkPreviewPending />}>
      <PreviewBody params={params} />
    </Suspense>
  );
}

/** Exported for its own test, which is where the guards are checked. */
export const PreviewBody = async ({
  params,
}: {
  params: PageProps<"/preview/[slug]">["params"];
}) => {
  const { slug } = await params;

  /*
   * No `decodeURIComponent`: Next has already decoded the segment, and
   * decoding twice throws on anything containing a literal `%` —
   * `/preview/100%25` arrives as `100%` and became a `URIError`, which is a
   * 500 where the not-found sheet was the answer.
   *
   * Shape-checked before it is printed, like `/missing` and `/ended` both do.
   * This page is reachable directly, so the segment is a string a stranger
   * wrote, and it is rendered as THIS app's own short address — without the
   * check, `/preview/confirm-your-account-now` reads as an address we issued.
   */
  if (!couldBeSlug(slug)) return <LinkNotFound />;

  const target = await findRedirectTarget(db, slug);
  const decision = decideRedirect(target, new Date());

  switch (decision.kind) {
    case "go":
      return (
        <LinkPreview
          slug={decision.target.slug}
          destinationUrl={decision.target.destinationUrl}
        />
      );
    case "paused":
      return <LinkEnded slug={decision.slug} reason="paused" />;
    case "expired":
      return (
        <LinkEnded
          slug={decision.slug}
          reason="date"
          expiresAt={decision.expiresAt}
        />
      );
    case "missing":
      return <LinkNotFound slug={slug} />;
  }
};

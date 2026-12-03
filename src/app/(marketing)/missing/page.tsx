import { Suspense } from "react";

import { LinkNotFound } from "@/components/link-gone";
import { isSlugShaped } from "@/lib/links/validate";

export const metadata = { title: "Link not found · tiny-url" };

/**
 * The 404 body, as a page the slug handler can fetch. Sibling of `/ended`,
 * and it exists for the same reason that one does: Next 16 gives a page no way
 * to set a status, so `app/[slug]/route.ts` serves this HTML under a real 404.
 *
 * `not-found.tsx` stays where it is and keeps answering Next's own 404 for an
 * unknown *path*. The difference is the slug: that one carries none, because
 * an unknown path has none, and its comment already said step 5 would render
 * the same body with one. This is that.
 *
 * Both this and `/ended` are retired by step 11's middleware, which can
 * rewrite and therefore needs no fetchable body at all.
 */
export default function MissingPage({ searchParams }: PageProps<"/missing">) {
  return (
    <Suspense fallback={<LinkNotFound />}>
      <MissingBody searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Exported for its own test. Everything it reads arrived in a URL a stranger
 * could have written — this page is reachable directly, not only through the
 * handler — so the slug is shape-checked before being printed as this app's
 * own address.
 */
export const MissingBody = async ({
  searchParams,
}: {
  searchParams: PageProps<"/missing">["searchParams"];
}) => {
  const params = await searchParams;
  const slug = isSlugShaped(params.slug) ? params.slug : undefined;
  return <LinkNotFound slug={slug} />;
};

import { Suspense } from "react";

import { LinkDetailView } from "@/components/link-detail-view";

export const metadata = { title: "One link’s clicks · tiny-url" };

/**
 * `LinkDetailView` reads the range from the URL with `useSearchParams`, which
 * suspends, so it needs a boundary above it — and with `cacheComponents` on,
 * without one the route cannot prerender a shell at all.
 *
 * The fallback is what that shell *is*. A boundary with none prerenders the
 * header over an empty page, which is the same mistake `/dashboard` was fixed
 * for: everything inside the boundary is left out of the shell, so the view's
 * own loading state arrives no earlier than the view does.
 */
export default function LinkDetailPage({
  params,
}: PageProps<"/dashboard/[id]">) {
  return (
    <Suspense fallback={<DetailLoading />}>
      <DetailBody params={params} />
    </Suspense>
  );
}

/**
 * The shell: the shape of the page with nothing in it yet. Deliberately not a
 * copy of the header card — the id is not known here, so there is nothing to
 * put in one, and a card of grey boxes that then changes height is worse than
 * a line that says what is happening.
 */
const DetailLoading = () => (
  <main className="container-page py-2xl">
    <p role="status" className="text-sm text-muted">
      Loading this link
    </p>
  </main>
);

/** Awaiting params is runtime data too, so it happens inside the boundary. */
const DetailBody = async ({
  params,
}: {
  params: PageProps<"/dashboard/[id]">["params"];
}) => {
  const { id } = await params;
  return <LinkDetailView id={id} />;
};

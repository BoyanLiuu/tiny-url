import { Suspense } from "react";

import { LinksLoading } from "@/components/links-states";
import { LinksView } from "@/components/links-view";

export const metadata = { title: "Your links · tiny-url" };

/**
 * `LinksView` reads the filters from the URL with `useSearchParams`, which
 * suspends, so it needs a boundary above it.
 *
 * The fallback is the list's own loading state, not nothing. With
 * `cacheComponents` on, everything inside this boundary is left out of the
 * prerendered shell, so a boundary with no fallback shipped a dashboard whose
 * first paint was the header and an empty page — the view's own skeleton is
 * inside the boundary too, and so arrives no earlier than the view does. It is
 * the same component either way, so nothing changes shape when it swaps.
 */
export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="container-page py-2xl">
          <LinksLoading />
        </main>
      }
    >
      <LinksView />
    </Suspense>
  );
}

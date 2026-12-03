"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { DeleteLinkDialog } from "@/components/delete-link-dialog";
import {
  LinksEmpty,
  LinksError,
  LinksSignedOut,
  LinksLoading,
  LinksNoMatch,
  LinksPager,
  LinksStale,
} from "@/components/links-states";
import { LinksTable } from "@/components/links-table";
import { LinksToolbar } from "@/components/links-toolbar";
import { deleteLink, listLinks } from "@/lib/api/links";
import type { Link, LinkStatusFilter } from "@/lib/api/types";

const STATUSES: readonly LinkStatusFilter[] = ["all", "live", "ended"];

/** The URL is untrusted input, so an unknown `status` reads as no filter. */
const asStatus = (value: string | null): LinkStatusFilter =>
  STATUSES.find((status) => status === value) ?? "all";

/** Likewise a page: anything that is not a whole number above zero is the first. */
const asPage = (value: string | null) => {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
};

export const LinksView = () => {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [pendingDelete, setPendingDelete] = useState<Link | null>(null);

  // The URL owns the filters, so a filtered list survives a refresh and can
  // be sent to someone. Written with `replace`, not `push`: a debounced search
  // writes on roughly every word, and pushing those would bury whatever page
  // the user came from under a stack of its own keystrokes. The cost is that
  // Back leaves the dashboard rather than stepping through the searches.
  const status = asStatus(params.get("status"));
  const q = params.get("q") ?? "";
  const requested = asPage(params.get("page"));

  const setParams = useCallback(
    (next: { status?: LinkStatusFilter; q?: string; page?: number }) => {
      // Merged into the URL as it stands now, not into the `params` of the
      // render this callback was made in. Those differ for as long as a
      // `replace` takes to reach `useSearchParams`, and both writers are
      // one-key writes merged onto the other's: from the stale copy, a chip
      // clicked while the search debounce was pending lost whichever landed
      // first.
      const updated = new URLSearchParams(window.location.search);

      // Each key decides its own default, rather than one rule over the pair:
      // "all" means no status filter, but it is also a word someone can search
      // for, and a shared rule dropped `q=all` as if it were the default. The
      // search then never settled — the box held "all", the URL held nothing,
      // and the debounce re-sent it on every render.
      if (next.status !== undefined) {
        if (next.status === "all") updated.delete("status");
        else updated.set("status", next.status);
      }
      // A filter or a search changes what the pages hold, so it returns to the
      // first one. Page 3 of an old result set is a page that may not exist in
      // the new one, and "no links match" on a search that found plenty is the
      // worst way to find that out.
      if (next.status !== undefined || next.q !== undefined) {
        updated.delete("page");
      }

      if (next.page !== undefined) {
        if (next.page <= 1) updated.delete("page");
        else updated.set("page", String(next.page));
      }

      if (next.q !== undefined) {
        if (next.q === "") updated.delete("q");
        else updated.set("q", next.q);
      }

      const search = updated.toString();
      router.replace(search === "" ? "/dashboard" : `/dashboard?${search}`, {
        scroll: false,
      });
    },
    [router],
  );

  const links = useQuery({
    queryKey: ["links", { status, q, page: requested }],
    queryFn: () => listLinks({ status, q, page: requested }),
    // The page is part of the key, so without this every page change unmounts
    // the table and the pager: the Next button the cursor was on disappears
    // from under it, focus falls to the body, the rows blank to the skeleton,
    // and the live region that announces the new slice is remounted rather
    // than updated, so it never announces anything.
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: deleteLink,
    onSuccess: async () => {
      setPendingDelete(null);
      await queryClient.invalidateQueries({ queryKey: ["links"] });
    },
  });

  const page = links.data;
  const searching = q.trim() !== "" || status !== "all";

  const lastPage =
    page === undefined
      ? 1
      : Math.max(Math.ceil(page.totalLinks / page.pageSize), 1);

  // Asking for page 3 of a two-page list answers an empty page, which reads as
  // "nothing matches" on a search that matched plenty. The clamp happens here
  // rather than in the URL writer because only the answer knows how many pages
  // there are — deleting the last row on the last page is the way in.
  useEffect(() => {
    if (page !== undefined && requested > lastPage) {
      setParams({ page: lastPage });
    }
  }, [page, requested, lastPage, setParams]);

  // A failed first load and a failed refresh are different situations: one has
  // nothing to show, the other still has the rows from a moment ago. Rendering
  // the error panel on both put it above a populated table and took the
  // toolbar away with it.
  /*
   * A 401 is not a failure to load, it is a failure to be signed in — and the
   * two want different screens, because `Try again` cannot fix the second.
   * The `unauthenticated` code exists for exactly this and nothing read it
   * until now: an expired session showed "Your links didn't load" with a
   * button that would be refused identically every time.
   */
  const signedOut =
    links.isError &&
    (links.error as { code?: string }).code === "unauthenticated";
  const failedToLoad = links.isError && !signedOut && page === undefined;
  const failedToRefresh = links.isError && !signedOut && page !== undefined;

  /**
   * The toolbar stays mounted across every other state. Hiding it while the
   * list loads would move the search box out from under the cursor of someone
   * mid-type, and hiding it on a search that matched nothing would take away
   * the only control that fixes it.
   *
   * The two exceptions are the states where it has nothing to act on: an
   * account with no links at all, and a first load that failed with no filter
   * set. A failed load *with* a filter keeps it, or the filter whose request
   * failed is the one thing you can no longer change.
   */
  const nothingToFilter =
    !searching && (failedToLoad || page?.counts.all === 0);

  // A failed delete's message belongs to that attempt, and clearing it on the
  // way in covers both ways the last dialog closed, "Keep it" and Escape,
  // which clearing it on the way out would each have to repeat.
  const askDelete = (link: Link) => {
    remove.reset();
    setPendingDelete(link);
  };

  /**
   * The counts are scoped to the search, so while one is active this is a
   * count of matches rather than of links. Saying "0 links" there would claim
   * the account is empty when it is not.
   *
   * `counts[status]` and not `counts.all`, because the status filter is part
   * of what is on screen: standing on Live, `counts.all` is the number the
   * search found before that filter and reads as a promise of rows that are
   * not there.
   *
   * Nothing at all once the load has failed: "Counting your links" is a
   * promise, and leaving it in an `aria-live` region beside an error panel
   * announces a count that is never coming.
   */
  const countLine = () => {
    if (failedToLoad) return "";
    if (page === undefined) return "Counting your links";
    const matches = page.counts[status];
    if (searching) return `${matches} matching`;
    return `${matches} ${matches === 1 ? "link" : "links"}`;
  };

  return (
    <main className="container-page py-2xl">
      <div className="flex flex-wrap items-end justify-between gap-md pb-lg">
        <div className="flex flex-col gap-2xs">
          <h1 className="text-display">Your links</h1>
          <p className="text-sm text-muted" aria-live="polite">
            {countLine()}
          </p>
        </div>
        <NextLink href="/dashboard/new" className="btn-ink no-underline">
          New link
        </NextLink>
      </div>

      {!nothingToFilter && (
        <LinksToolbar
          status={status}
          query={q}
          counts={page?.counts}
          onStatusChange={(next) => setParams({ status: next })}
          onQueryChange={(next) => setParams({ q: next })}
        />
      )}

      {links.isPending && <LinksLoading />}

      {signedOut && <LinksSignedOut />}
      {failedToLoad && <LinksError onRetry={() => void links.refetch()} />}

      {failedToRefresh && (
        <LinksStale
          onRetry={() => void links.refetch()}
          retrying={links.isFetching}
        />
      )}

      {page !== undefined && page.links.length > 0 && (
        <>
          <LinksTable links={page.links} onDelete={askDelete} />
          <LinksPager
            page={page.page}
            pageSize={page.pageSize}
            totalLinks={page.totalLinks}
            onPage={(next) => setParams({ page: next })}
          />
        </>
      )}

      {/*
       * An empty *page* is not an empty account. Deleting the last row on the
       * last page empties that page for the moment before the clamp moves you
       * off it, and "No links yet" told an owner of twenty links they had
       * none — straight after a destructive action, which is the worst moment
       * to be told that.
       */}
      {page !== undefined &&
        page.links.length === 0 &&
        (searching ? (
          <LinksNoMatch onClear={() => setParams({ q: "", status: "all" })} />
        ) : page.totalLinks === 0 ? (
          <LinksEmpty />
        ) : null)}

      <DeleteLinkDialog
        link={pendingDelete}
        pending={remove.isPending}
        failed={remove.isError}
        onConfirm={() => {
          if (pendingDelete !== null) remove.mutate(pendingDelete.id);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </main>
  );
};

"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import { DeleteLinkDialog } from "@/components/delete-link-dialog";
import {
  LinksEmpty,
  LinksError,
  LinksLoading,
  LinksNoMatch,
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

  const setParams = useCallback(
    (next: { status?: LinkStatusFilter; q?: string }) => {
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
    queryKey: ["links", { status, q }],
    queryFn: () => listLinks({ status, q }),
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

  // A failed first load and a failed refresh are different situations: one has
  // nothing to show, the other still has the rows from a moment ago. Rendering
  // the error panel on both put it above a populated table and took the
  // toolbar away with it.
  const failedToLoad = links.isError && page === undefined;
  const failedToRefresh = links.isError && page !== undefined;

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
        <NextLink
          href="/dashboard/new"
          className="rounded-input bg-ink px-lg py-sm text-sm text-cotton no-underline"
        >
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

      {failedToLoad && <LinksError onRetry={() => void links.refetch()} />}

      {failedToRefresh && (
        <LinksStale
          onRetry={() => void links.refetch()}
          retrying={links.isFetching}
        />
      )}

      {page !== undefined && page.links.length > 0 && (
        <LinksTable links={page.links} onDelete={askDelete} />
      )}

      {page !== undefined &&
        page.links.length === 0 &&
        (searching ? (
          <LinksNoMatch onClear={() => setParams({ q: "", status: "all" })} />
        ) : (
          <LinksEmpty />
        ))}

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

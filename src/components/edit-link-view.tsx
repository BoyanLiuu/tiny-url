"use client";

import { useQuery } from "@tanstack/react-query";
import NextLink from "next/link";

import { EditLinkForm } from "@/components/edit-link-form";
import { getLink } from "@/lib/api/links";
import { isApiError } from "@/lib/api/types";

/**
 * Loads the link the form edits, and reports the two ways that can fail.
 *
 * Same query key as the detail page's, so arriving here from it is instant and
 * saving invalidates one thing rather than two that can disagree.
 */
export const EditLinkView = ({ id }: { id: string }) => {
  const link = useQuery({ queryKey: ["link", id], queryFn: () => getLink(id) });

  if (link.isError) {
    // 404 and "not yours" are the same answer by design — §7 returns 404 for
    // both so that a 403 cannot confirm an id exists.
    const missing = isApiError(link.error) && link.error.code === "not-found";
    return (
      <main className="container-page py-2xl">
        <div role="alert" className="flex flex-col items-start gap-sm">
          <h1 className="text-display">
            {missing ? "That link is not here" : "This page didn’t load"}
          </h1>
          <p className="max-w-[52ch] text-sm text-muted">
            {missing
              ? "It may have been deleted, or it may belong to someone else."
              : "The link couldn’t be fetched just now."}
          </p>
          <NextLink href="/dashboard" className="text-sm underline">
            Back to your links
          </NextLink>
        </div>
      </main>
    );
  }

  return (
    <main className="container-page flex flex-col gap-lg py-2xl">
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex flex-wrap items-center gap-2xs text-muted">
          <li>
            <NextLink href="/dashboard" className="underline">
              Your links
            </NextLink>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            {link.data === undefined ? (
              "Loading"
            ) : (
              <NextLink href={`/dashboard/${id}`} className="underline">
                {link.data.title ?? link.data.slug}
              </NextLink>
            )}
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">Link settings</li>
        </ol>
      </nav>

      <h1 className="text-display">Link settings</h1>

      {link.data === undefined ? (
        <p role="status" className="text-sm text-muted">
          Loading this link
        </p>
      ) : (
        /*
         * Keyed by the link, so the form's fields are state initialised from
         * it: without the key, arriving at a different link's settings while
         * this one is mounted would keep the first one's values in the inputs.
         */
        <EditLinkForm key={link.data.id} link={link.data} />
      )}
    </main>
  );
};

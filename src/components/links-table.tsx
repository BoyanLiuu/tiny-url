"use client";

import { Check, Copy, Pencil, Trash2 } from "lucide-react";
import NextLink from "next/link";
import { useEffect, useState } from "react";

import { LinkStatusChip } from "@/components/link-status-chip";
import { MOCK_HOST } from "@/lib/api/mock";
import type { Link } from "@/lib/api/types";

const MADE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const CLICKS = new Intl.NumberFormat("en-GB");

/**
 * The design's table has both a "30 days" and an "All time" column. Only
 * all-time ships: the plan's list query is one grouped aggregate, and a
 * 30-day count means a second one with a date predicate on the dashboard's
 * only query — the one §3 tuned a composite index for.
 */
export const LinksTable = ({
  links,
  onDelete,
}: {
  links: Link[];
  onDelete: (link: Link) => void;
}) => (
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <caption className="sr-only">
        Your short links, newest first. Each row has its title, short link,
        destination, total clicks, the date it was made and its status.
      </caption>
      <thead>
        <tr className="border-b border-rule text-xs text-muted">
          <th scope="col" className="py-sm pr-md text-left font-[400]">
            Link
          </th>
          <th scope="col" className="py-sm pr-md text-left font-[400]">
            Goes to
          </th>
          <th scope="col" className="py-sm pr-md text-right font-[400]">
            All time
          </th>
          <th scope="col" className="py-sm pr-md text-left font-[400]">
            Made
          </th>
          <th scope="col" className="py-sm pr-md text-left font-[400]">
            Status
          </th>
          <th scope="col" className="py-sm">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {links.map((link) => (
          <LinkRow key={link.id} link={link} onDelete={onDelete} />
        ))}
      </tbody>
    </table>
  </div>
);

const LinkRow = ({
  link,
  onDelete,
}: {
  link: Link;
  onDelete: (link: Link) => void;
}) => {
  const shortUrl = `https://${MOCK_HOST}/${link.slug}`;
  // What a row is called in an action's accessible name. Without a title the
  // slug is the only thing that identifies it.
  const name = link.title ?? link.slug;

  return (
    <tr className="border-b border-rule">
      <td className="py-sm pr-md">
        <NextLink
          href={`/dashboard/${link.id}`}
          className="block no-underline hover:underline"
        >
          {link.title === null ? (
            // An em dash rather than a blank: a gap to fill reads as something
            // you can do, and the edit screen is where you do it.
            // `aria-label` on a bare span is unreliable, so the name is a
            // real element and the dash is decoration.
            <>
              <span className="sr-only">No title</span>
              <span className="text-muted" aria-hidden="true">
                —
              </span>
            </>
          ) : (
            <span className="text-ink">{link.title}</span>
          )}
        </NextLink>
        <span className="block font-outlier text-xs text-muted">
          {MOCK_HOST}/{link.slug}
        </span>
      </td>

      <td className="max-w-[22rem] py-sm pr-md">
        {/*
         * `title` carries the whole address on hover, because the fixture
         * destination is 791 characters and the cell shows one line of it.
         */}
        <span
          className="block truncate font-outlier text-xs text-ink-2"
          title={link.destinationUrl}
        >
          {displayDestination(link.destinationUrl)}
        </span>
      </td>

      <td className="py-sm pr-md text-right tabular">
        {CLICKS.format(link.totalClicks)}
      </td>

      <td className="py-sm pr-md whitespace-nowrap text-muted">
        {MADE.format(new Date(link.createdAt))}
      </td>

      <td className="py-sm pr-md">
        <LinkStatusChip link={link} />
      </td>

      <td className="py-sm">
        <div className="flex justify-end gap-2xs">
          <CopyButton shortUrl={shortUrl} name={name} />
          <NextLink
            href={`/dashboard/${link.id}`}
            aria-label={`Edit ${name}`}
            className="grid place-items-center rounded-input border border-rule-2 p-2xs no-underline"
          >
            <Pencil aria-hidden="true" className="size-[14px]" />
          </NextLink>
          <button
            type="button"
            onClick={() => onDelete(link)}
            aria-label={`Delete ${name}`}
            className="grid place-items-center rounded-input border border-rule-2 p-2xs text-error"
          >
            <Trash2 aria-hidden="true" className="size-[14px]" />
          </button>
        </div>
      </td>
    </tr>
  );
};

const COPY_FEEDBACK_MS = 2500;

const COPY_FAILED = "Copy did not work here. Select the address and copy it.";

/**
 * A copy with no answer is indistinguishable from a copy that did not happen,
 * and this one can genuinely not happen: the Clipboard API needs a secure
 * context and the permission, so it is absent over plain http and can reject.
 * The design says "Copied" in a live region and falls back to telling you to
 * select the address yourself, which is the only instruction that still works
 * when the API is missing.
 */
const CopyButton = ({ shortUrl, name }: { shortUrl: string; name: string }) => {
  // Each answer is its own object, so clicking copy again while the last
  // "Copied" is still showing starts the two and a half seconds over. Holding
  // the state as a bare string, a second identical answer changed nothing and
  // the message went away on the first click's timer.
  const [answer, setAnswer] = useState<{ result: "copied" | "failed" } | null>(
    null,
  );
  const result = answer?.result;

  useEffect(() => {
    if (answer === null) return;
    const timer = setTimeout(() => setAnswer(null), COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [answer]);

  const copy = () => {
    // Everything here is guarded, because every part of it is optional in
    // some browser: `clipboard` is absent outside a secure context,
    // `writeText` can be missing where `clipboard` is not, the call can throw
    // on the spot, and the promise can reject. All five land on the same
    // message, since the user's move is the same one in each case.
    try {
      const written = navigator.clipboard?.writeText(shortUrl);
      if (written === undefined) {
        setAnswer({ result: "failed" });
        return;
      }
      written.then(
        () => setAnswer({ result: "copied" }),
        () => setAnswer({ result: "failed" }),
      );
    } catch {
      setAnswer({ result: "failed" });
    }
  };

  return (
    <span className="flex flex-col items-end gap-3xs">
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy the link for ${name}`}
        className="grid place-items-center rounded-input border border-rule-2 p-2xs"
      >
        {result === "copied" ? (
          <Check aria-hidden="true" className="size-[14px]" />
        ) : (
          <Copy aria-hidden="true" className="size-[14px]" />
        )}
      </button>

      {/*
       * Success is announced and shown as the tick on the button, so it stays
       * in the live region only. A failure has no icon to carry it and is the
       * case where the user has to do something, so it is on screen too.
       */}
      <span
        role="status"
        className={
          result === "failed"
            ? "max-w-[14rem] text-right text-xs text-error"
            : "sr-only"
        }
      >
        {result === "copied"
          ? "Copied"
          : result === "failed"
            ? COPY_FAILED
            : ""}
      </span>
    </span>
  );
};

/** Drops the scheme, which is noise in a column this narrow. */
const displayDestination = (destinationUrl: string) => {
  try {
    const url = new URL(destinationUrl);
    return `${url.host}${url.pathname}${url.search}`;
  } catch {
    return destinationUrl;
  }
};

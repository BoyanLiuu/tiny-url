"use client";

import { Pencil, Trash2 } from "lucide-react";
import NextLink from "next/link";

import { CopyButton } from "@/components/copy-button";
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
 *
 * **Below 40rem the table restacks**, each row becoming a labelled block —
 * which is what `app.css` does, for the reason it gives: six columns on a
 * phone is a sideways scroll through the thing you came to read. The header
 * row goes with it, so every cell that survives carries its own label, and
 * the destination and the date are dropped rather than wrapped.
 *
 * `overflow-x-auto` stays for the sizes in between, where it is still a table
 * and may still not fit.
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
      <thead className="max-sm:hidden">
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
    <tr className="border-b border-rule max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-start max-sm:gap-x-md max-sm:gap-y-2xs max-sm:py-md">
      <td className="py-sm pr-md max-sm:block max-sm:py-0">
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
        <span className="block font-outlier text-xs break-all text-muted">
          {MOCK_HOST}/{link.slug}
        </span>
      </td>

      <td className="max-w-[22rem] py-sm pr-md max-sm:hidden">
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

      {/*
       * The count keeps its own label once the header is gone — a bare number
       * under a title is a number nobody can name.
       */}
      <td className="py-sm pr-md text-right tabular max-sm:block max-sm:py-0 max-sm:text-left">
        {CLICKS.format(link.totalClicks)}
        <span className="hidden text-xs text-muted max-sm:inline">
          {" "}
          {link.totalClicks === 1 ? "click" : "clicks"}, all time
        </span>
      </td>

      <td className="py-sm pr-md whitespace-nowrap text-muted max-sm:hidden">
        {MADE.format(new Date(link.createdAt))}
      </td>

      <td className="py-sm pr-md max-sm:col-start-2 max-sm:row-start-1 max-sm:block max-sm:justify-self-end max-sm:py-0">
        <LinkStatusChip link={link} />
      </td>

      <td className="py-sm max-sm:col-span-2 max-sm:block max-sm:pt-2xs">
        <div className="flex justify-end gap-2xs max-sm:justify-start">
          <CopyButton shortUrl={shortUrl} name={name} />
          {/*
           * The pencil goes to the settings screen, as the design has it —
           * it pointed at the link's own page while that screen did not
           * exist, which made "Edit" a word for "look at".
           */}
          <NextLink
            href={`/dashboard/${link.id}/edit`}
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

/** Drops the scheme, which is noise in a column this narrow. */
const displayDestination = (destinationUrl: string) => {
  try {
    const url = new URL(destinationUrl);
    return `${url.host}${url.pathname}${url.search}`;
  } catch {
    return destinationUrl;
  }
};

import { LinkStatusChip } from "@/components/link-status-chip";
import { shortHost } from "@/lib/links/short-host";
import type { Link } from "@/lib/api/types";

/**
 * A sample of the dashboard's list, on the landing page.
 *
 * Illustration, not data: nothing here knows about any link, and there is
 * deliberately nothing to click — a landing page that hands you a dead copy
 * button teaches you the product is broken.
 *
 * It renders the real `LinkStatusChip` against made-up links rather than
 * drawing lookalike pills, so the badge a visitor sees here is the badge they
 * will see signed in, including the day it falls on. A picture of the product
 * that drifts from the product is worse than no picture.
 */
const SAMPLE: readonly Link[] = [
  {
    id: "sample-1",
    slug: "launch",
    title: "Launch post",
    destinationUrl: "https://example.com/blog/launching-the-thing",
    clerkUserId: null,
    isActive: true,
    expiresAt: null,
    createdAt: "2026-11-19T10:00:00.000Z",
    totalClicks: 1284,
  },
  {
    id: "sample-2",
    slug: "talk-slides",
    title: "Talk slides: indexes and you",
    destinationUrl: "https://example.com/talks/indexes-and-you",
    clerkUserId: null,
    isActive: true,
    // Four days out, so the chip reads as a date rather than "Live" — the
    // whole point of showing a date instead of "expiring soon".
    //
    // Mid-day on purpose. A real expiry is the last millisecond of a day in
    // its owner's zone; a *sample* has no owner, and at `23:59:59.999Z` this
    // read "Expires 7 Dec" for every reader east of Greenwich. Noon moves that
    // to the two offsets past ±12 — Auckland in December reads the 7th — and
    // no single instant can be one date in every zone, which is the whole
    // reason a real expiry carries its owner's. On an illustration a day
    // either side is cosmetic; what must not drift is the *status*, and that
    // compares instants against the frozen `now` below, so it cannot.
    expiresAt: "2026-12-06T12:00:00.000Z",
    createdAt: "2026-11-02T10:00:00.000Z",
    totalClicks: 512,
  },
  {
    id: "sample-3",
    slug: "cfp-form",
    title: "Call for proposals",
    destinationUrl: "https://example.com/forms/cfp",
    clerkUserId: null,
    isActive: false,
    expiresAt: null,
    createdAt: "2026-10-14T10:00:00.000Z",
    totalClicks: 500,
  },
];

const CLICKS = new Intl.NumberFormat("en-GB");

const SAMPLE_NOW = new Date("2026-12-02T12:00:00.000Z");

export const ShowcaseLinks = () => (
  <article className="flex flex-col gap-md surface-stock p-xl">
    <table className="w-full text-sm">
      <caption className="sr-only">
        Three sample links as the dashboard lists them, with their short
        address, total clicks and status
      </caption>
      <thead>
        <tr className="border-b border-rule text-xs text-muted">
          <th scope="col" className="py-sm pr-md text-left font-[400]">
            Link
          </th>
          <th scope="col" className="py-sm pr-md text-right font-[400]">
            All time
          </th>
          <th scope="col" className="py-sm text-left font-[400]">
            Status
          </th>
        </tr>
      </thead>
      <tbody>
        {SAMPLE.map((link) => (
          <tr key={link.id} className="border-b border-rule">
            <td className="py-sm pr-md">
              <span className="block text-ink">{link.title}</span>
              {/* `break-all` so the address can give way on a phone: it is
                  the longest unbreakable thing in the table, and the column
                  cannot shrink past it otherwise. */}
              <span className="block font-outlier text-xs break-all text-muted">
                {shortHost()}/{link.slug}
              </span>
            </td>
            <td className="py-sm pr-md text-right tabular">
              {CLICKS.format(link.totalClicks)}
            </td>
            <td className="py-sm">
              {/*
               * A fixed `now`, so the sample reads the same next month: the
               * chip is a function of the clock, and a date four days out
               * becomes "Expired" if nobody moves it.
               */}
              <LinkStatusChip link={link} now={SAMPLE_NOW} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>

    <p className="text-xs text-muted">
      Switch a link off and it stops without losing its clicks. Delete it and
      the address reads as though it never existed.
    </p>
  </article>
);

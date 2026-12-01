import type { Link } from "@/lib/api/types";
import { linkStatus, type LinkStatus } from "@/lib/links/status";

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const DATE_WITH_YEAR = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * Day and month, as the design draws it — and the year as well when it is not
 * this one, because "Expired 31 Oct" on a link that ended last year reads as
 * one that ended last month.
 */
const onDate = (when: string, now: Date) => {
  const date = new Date(when);
  const format =
    date.getFullYear() === now.getFullYear() ? DATE : DATE_WITH_YEAR;
  return format.format(date);
};

/**
 * The design draws five badges; this renders four. "Click limit reached" is
 * gone with `max_clicks`, which was cut so the redirect never has to count.
 *
 * Expiry dates are shown rather than described, because "Expires 13 Nov" tells
 * you whether to act and "Expiring soon" does not.
 */
const label = (link: Link, status: LinkStatus, now: Date) => {
  if (status === "live") return "Live";
  if (status === "paused") return "Paused";

  const on = link.expiresAt === null ? null : onDate(link.expiresAt, now);
  if (status === "expiring") return on === null ? "Expiring" : `Expires ${on}`;
  return on === null ? "Expired" : `Expired ${on}`;
};

/**
 * Two treatments, not four, because `app.css` has two — `.chip` and
 * `.chip--ended`. Ended is the darker of the pair there, and this had it
 * inverted: a finished link was drawn in muted grey, which is the colour this
 * design system uses for things that need less attention rather than more.
 *
 * So Live and Expires read the same, deliberately: the date is what separates
 * them, and the chip's own job is to mark the ones that stopped.
 */
export const LinkStatusChip = ({
  link,
  now = new Date(),
}: {
  link: Link;
  /** Injectable only so a test can stand a year away from the fixtures. */
  now?: Date;
}) => {
  const status = linkStatus(link, now);
  const ended = status === "expired" || status === "paused";

  return (
    <span
      data-status={status}
      className={`inline-flex min-h-6 items-center rounded-input border px-xs text-xs font-[500] whitespace-nowrap ${
        ended ? "border-ink-2 text-ink" : "border-rule-2 text-ink-2"
      }`}
    >
      {label(link, status, now)}
    </span>
  );
};

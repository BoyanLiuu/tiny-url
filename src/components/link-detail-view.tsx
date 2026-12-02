"use client";

import { useQuery } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { BreakdownTable } from "@/components/breakdown-table";
import { ClicksChart } from "@/components/clicks-chart";
import { CopyButton } from "@/components/copy-button";
import { LinkStatusChip } from "@/components/link-status-chip";
import { getLink, getStats } from "@/lib/api/links";
import { MOCK_HOST } from "@/lib/api/mock";
import { isApiError, type Link, type LinkRange } from "@/lib/api/types";

const RANGES = [
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All time" },
] as const satisfies readonly { value: LinkRange; label: string }[];

const NOTE: Record<LinkRange, string> = {
  "24h": "The last 24 hours, by hour.",
  "7d": "The last 7 days, quiet days shown as zero.",
  "30d": "The last 30 days, quiet days shown as zero.",
  // Up to a point: the window is the link's age, capped, so a link older than
  // the cap shows the most recent stretch of it rather than all of it.
  all: "Every day since it was made, up to 45, quiet days shown as zero.",
};

const CLICKS = new Intl.NumberFormat("en-GB");

const MADE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const LAST_CLICK = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const asRange = (value: string | null): LinkRange => {
  const found = RANGES.find((range) => range.value === value);
  return found === undefined ? "30d" : found.value;
};

export const LinkDetailView = ({ id }: { id: string }) => {
  const router = useRouter();
  const params = useSearchParams();
  const range = asRange(params.get("range"));

  // Two queries, not one: the link does not change when the range does, so
  // they want separate cache keys. Toggling the range refetches the stats and
  // leaves the header card alone.
  const link = useQuery({
    queryKey: ["link", id],
    queryFn: () => getLink(id),
  });

  const stats = useQuery({
    queryKey: ["stats", id, range],
    queryFn: () => getStats(id, range),
  });

  const setRange = (next: LinkRange) => {
    const updated = new URLSearchParams(params);
    if (next === "30d") updated.delete("range");
    else updated.set("range", next);
    const search = updated.toString();
    router.replace(
      search === "" ? `/dashboard/${id}` : `/dashboard/${id}?${search}`,
      { scroll: false },
    );
  };

  if (link.isError) {
    const missing = isApiError(link.error) && link.error.code === "not-found";
    return (
      <main className="container-page py-2xl">
        <div role="alert" className="flex flex-col gap-sm">
          <h1 className="text-display">
            {missing ? "That link is not here" : "This page didn’t load"}
          </h1>
          <p className="max-w-[52ch] text-sm text-muted">
            {missing
              ? "It may have been deleted, or it may belong to someone else."
              : "The link couldn’t be fetched just now."}
          </p>
          <NextLink href="/dashboard" className="w-fit text-sm underline">
            Back to your links
          </NextLink>
        </div>
      </main>
    );
  }

  return (
    <main className="container-page flex flex-col gap-xl py-2xl">
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex items-center gap-2xs text-muted">
          <li>
            <NextLink href="/dashboard" className="underline">
              Your links
            </NextLink>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">
            {link.data === undefined
              ? "Loading"
              : (link.data.title ?? link.data.slug)}
          </li>
        </ol>
      </nav>

      {link.data !== undefined && <HeaderCard link={link.data} />}

      <div className="flex flex-wrap items-center justify-between gap-md">
        <fieldset className="flex items-center gap-2xs border-0 p-0">
          <legend className="sr-only">Range</legend>
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={range === option.value}
              onClick={() => setRange(option.value)}
              className={`rounded-pill px-md py-2xs text-sm ${
                range === option.value ? "bg-cotton shadow-stock" : "text-muted"
              }`}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
        <p className="text-xs text-muted">{NOTE[range]}</p>
      </div>

      {stats.isPending && (
        <p role="status" className="text-sm text-muted">
          Loading the clicks
        </p>
      )}

      {stats.isError && (
        <div role="alert" className="flex flex-col items-start gap-sm py-xl">
          <h2 className="text-section">The clicks didn’t load</h2>
          <p className="max-w-[52ch] text-sm text-muted">
            The numbers couldn’t be fetched just now. The link still redirects
            and every click is still counted.
          </p>
          <button
            type="button"
            onClick={() => void stats.refetch()}
            className="rounded-input bg-ink px-md py-xs text-sm text-cotton"
          >
            Try again
          </button>
        </div>
      )}

      {stats.data !== undefined && stats.data.totalClicks === 0 && (
        <div className="flex flex-col items-start gap-sm py-xl">
          <h2 className="text-section">No clicks in this range</h2>
          <p className="max-w-[52ch] text-sm text-muted">
            No one has opened this link in the range you picked. Try a longer
            one, or share the link and check back.
          </p>
        </div>
      )}

      {stats.data !== undefined && stats.data.totalClicks > 0 && (
        <>
          <section
            aria-label="Summary for this range"
            className="grid gap-lg border-y border-rule py-lg sm:grid-cols-3"
          >
            <Figure
              label="Clicks"
              value={CLICKS.format(stats.data.totalClicks)}
            />
            <Figure
              label="Unique visitors"
              value={CLICKS.format(stats.data.uniqueVisitors)}
              // The design says "counted once per visitor per day". The pepper
              // is constant so that a unique count holds over any range — the
              // per-day wording describes the rotating salt that was rejected.
              note="counted once per visitor, across the whole range"
            />
            <Figure
              label="Last click"
              value={
                stats.data.lastClickAt === null
                  ? "—"
                  : `${LAST_CLICK.format(new Date(stats.data.lastClickAt))} UTC`
              }
            />
          </section>

          {/*
           * The bucket count comes from the answer, not from a table here:
           * "all time" is as long as the link has existed, which only the
           * server knows, and a client guess padded the chart with days the
           * link did not exist for.
           */}
          <ClicksChart
            series={stats.data.series}
            granularity={stats.data.granularity}
            buckets={stats.data.buckets}
          />

          <div className="grid gap-xl lg:grid-cols-3">
            <BreakdownTable
              title="Where clicks came from"
              columnLabel="Source"
              rows={stats.data.referrers}
              total={stats.data.totalClicks}
            />
            <BreakdownTable
              title="Countries"
              columnLabel="Country"
              rows={stats.data.countries}
              total={stats.data.totalClicks}
            />
            <BreakdownTable
              title="Devices"
              columnLabel="Device"
              rows={stats.data.devices}
              total={stats.data.totalClicks}
            />
          </div>
        </>
      )}
    </main>
  );
};

const Figure = ({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) => (
  <div className="flex flex-col gap-3xs">
    <span className="text-sm text-muted">{label}</span>
    <span className="text-3xl tabular">{value}</span>
    {note !== undefined && <span className="text-xs text-muted">{note}</span>}
  </div>
);

/**
 * The design's header card. Its "Click limit — None" field is absent: click
 * limits were cut, so a field that can only ever read "None" is a promise of a
 * mechanism that does not exist.
 */
const HeaderCard = ({ link }: { link: Link }) => (
  <article className="flex flex-col gap-md rounded-stock bg-cotton p-xl shadow-stock">
    <div className="flex flex-wrap items-start justify-between gap-md">
      {/* `min-w-0` so the column can shrink: the short address is one
          unbreakable run in a monospace face, and as a flex item's
          min-content it pushed the card 168px past a 320px screen. */}
      <div className="flex min-w-0 flex-col gap-2xs">
        <h1 className="text-display">
          {link.title ?? (
            <>
              <span className="sr-only">No title</span>
              <span className="text-muted" aria-hidden="true">
                —
              </span>
            </>
          )}
        </h1>
        <div className="flex flex-wrap items-center gap-xs">
          <span className="font-outlier text-md break-all sm:text-lg">
            {MOCK_HOST}/{link.slug}
          </span>
          <CopyButton
            shortUrl={`https://${MOCK_HOST}/${link.slug}`}
            name={link.title ?? link.slug}
          />
        </div>
        <a
          href={link.destinationUrl}
          target="_blank"
          rel="noopener"
          className="max-w-[60ch] truncate font-outlier text-xs text-muted"
          title={link.destinationUrl}
        >
          {link.destinationUrl}
        </a>
      </div>

      <div className="flex flex-col items-end gap-sm">
        <LinkStatusChip link={link} />
        <NextLink
          href={`/dashboard/${link.id}/edit`}
          className="rounded-input border border-rule-2 bg-paper px-md py-xs text-sm no-underline"
        >
          Edit link
        </NextLink>
      </div>
    </div>

    <div className="flex flex-wrap gap-xl border-t border-rule pt-md">
      <Field label="Made" value={MADE.format(new Date(link.createdAt))} />
      <Field
        label="Stops"
        value={
          link.expiresAt === null
            ? "Never"
            : MADE.format(new Date(link.expiresAt))
        }
      />
      <Field label="Clicks, all time" value={CLICKS.format(link.totalClicks)} />
    </div>
  </article>
);

const Field = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col gap-3xs">
    <span className="text-xs text-muted">{label}</span>
    <span className="text-sm tabular">{value}</span>
  </div>
);

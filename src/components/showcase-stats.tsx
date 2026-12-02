/**
 * A sample of one link's analytics, on the landing page.
 *
 * The bars are plain elements with fixed heights, not the real chart. Recharts
 * measures its container in the browser, so putting it here would make the
 * landing page a client page and ship a charting library to someone who has
 * not signed in — for a picture whose numbers never change. The design's own
 * chart is static markup for the same reason.
 *
 * The figures are a worked example rather than round numbers: 1,284 clicks
 * from 826 visitors is the total-versus-unique distinction the product is
 * built on, and it only means anything because the visitor hash is stable
 * rather than rotating daily.
 */
const SERIES = [
  { day: "Mon", share: 48 },
  { day: "Tue", share: 62 },
  { day: "Wed", share: 0 },
  { day: "Thu", share: 71 },
  { day: "Fri", share: 100 },
  { day: "Sat", share: 34 },
  { day: "Sun", share: 57 },
] as const;

const SOURCES = [
  { name: "news.ycombinator.com", share: 47 },
  { name: "github.com", share: 18 },
  { name: "Direct or unknown", share: 17 },
  { name: "Other sources", share: 18 },
] as const;

export const ShowcaseStats = () => (
  <article className="flex flex-col gap-lg surface-stock p-xl">
    <div className="flex flex-wrap gap-xl">
      <Figure label="Clicks" value="1,284" />
      <Figure label="Unique visitors" value="826" />
      <Figure label="Last click" value="09:42" />
    </div>

    {/*
     * The figure carries the shape in words, as the design's own chart does
     * with its `aria-label` — *"Clicks per day, 14 Oct to 12 Nov; busiest 28
     * Oct with 820"*. The bars are then hidden: a reader who cannot see them
     * has been told what they say, and seven percentages read aloud would be
     * noise standing in for a picture. Without this the caption promised a
     * per-day breakdown that was nowhere in the accessible tree — the totals
     * above are totals.
     */}
    <figure
      className="flex flex-col gap-2xs"
      aria-label="Clicks per day over a sample week: busiest on Friday, and nothing at all on Wednesday"
    >
      <figcaption className="text-xs text-muted">
        Clicks per day, last week
      </figcaption>

      <div
        aria-hidden="true"
        className="flex h-[120px] items-end gap-sm border-b border-rule pb-3xs"
      >
        {SERIES.map((point) => (
          // `h-full` on the column, because a percentage height resolves
          // against the parent's *definite* height — against an auto one it
          // is zero, which drew a chart of no bars at all.
          <span
            key={point.day}
            className="flex h-full flex-1 flex-col items-center justify-end"
          >
            {/*
             * A quiet day keeps a 2px mark rather than disappearing, which is
             * both the design's minimum bar and what the real chart does.
             */}
            <span
              className="w-full max-w-[18px] rounded-t-[2px] bg-print"
              style={{ height: `${Math.max(point.share, 2)}%` }}
            />
          </span>
        ))}
      </div>

      <div aria-hidden="true" className="flex gap-sm">
        {SERIES.map((point) => (
          <span
            key={point.day}
            className="flex-1 text-center text-[10px] text-muted"
          >
            {point.day}
          </span>
        ))}
      </div>
    </figure>

    {/*
     * Hand-drawn rather than the dashboard's `BreakdownTable`, which is the
     * opposite of what the sibling file does with `LinkStatusChip` — and the
     * difference is the point. A status badge is a *token*: if the sample's
     * drifts from the product's, the page lies about what you will see. A
     * breakdown is a *layout*, and a teaser wants two compact columns rather
     * than the three the real table has, under a heading it would bring with
     * it.
     *
     * `h4`, not `h3`: the panel's own title is the `h3`, and a 12px grey label
     * announced as its peer misreads the page's shape.
     */}
    <div className="flex flex-col gap-sm">
      <h4 className="text-xs text-muted">Where they came from</h4>
      {SOURCES.map((source) => (
        <div key={source.name} className="flex flex-col gap-2xs">
          <div className="flex items-baseline justify-between gap-sm text-sm">
            <span>{source.name}</span>
            <span className="text-muted tabular">{source.share}%</span>
          </div>
          {/* `app.css`'s `.share`, same as the dashboard's own breakdown. */}
          <span
            aria-hidden="true"
            className="block h-[6px] rounded-[2px] bg-ink-2"
            style={{ width: `${source.share}%` }}
          />
        </div>
      ))}
    </div>
  </article>
);

const Figure = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col gap-3xs">
    <span className="text-xs text-muted">{label}</span>
    <span className="text-2xl tabular">{value}</span>
  </div>
);

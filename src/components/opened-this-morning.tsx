/**
 * The hero's second card: a sample click record, as the design file draws it.
 *
 * The rows are illustration, not live data — nothing on the landing page knows
 * about any link, and since the sample CARD beside them became a real working
 * link, saying so visibly rather than only in the table's caption is what
 * keeps the two from being read as one. They are kept exactly as drawn for one reason worth not
 * losing: `3f9ac1` appears twice, both from Germany, so five clicks are four
 * unique visitors. That is a worked example of total-versus-unique, and it is
 * only possible because the visitor hash is stable rather than rotating daily
 * — see the pepper decision in the project's decision log.
 */

const SAMPLE_OPENS = [
  { time: "09:42", from: "github.com", country: "Germany", visitor: "3f9ac1" },
  {
    time: "09:17",
    from: "news.ycombinator.com",
    country: "United States",
    visitor: "8b20e4",
  },
  { time: "08:55", from: "Direct", country: "Germany", visitor: "3f9ac1" },
  { time: "08:31", from: "t.co", country: "United Kingdom", visitor: "c47d19" },
  { time: "08:02", from: "lobste.rs", country: "France", visitor: "91aa07" },
] as const;

export const OpenedThisMorning = () => (
  <article
    // `app.css`'s phone geometry: full width, a gentler turn, and it sits
    // below the slip rather than tucked under it — the negative margin that
    // overlaps them needs two columns to make sense.
    // `min-w-0` for the same reason as the slip: a grid item sized by its own
    // min-content, which for a table is the widest cell it cannot break.
    className="mt-md flex w-full min-w-0 rotate-[0.6deg] flex-col gap-md surface-stock p-lg sm:-mt-lg sm:w-[min(94%,30rem)] sm:rotate-[1.4deg] sm:justify-self-end sm:px-xl sm:pt-2xl sm:pb-xl"
    aria-labelledby="record-title"
  >
    <div className="flex flex-wrap items-baseline justify-between gap-x-md gap-y-2xs">
      <h2 id="record-title" className="text-lg tracking-[-0.015em]">
        Opened this morning
      </h2>
      {/*
       * SAID WHERE A SIGHTED VISITOR CAN READ IT. The table's `<caption>`
       * already called these "five sample opens", and a caption is `sr-only` —
       * so everyone else saw five invented rows with a timestamp and a country
       * and no indication they were made up. Next to a sample card that is now
       * a REAL working link, unlabelled invented data reads as that link's
       * actual traffic.
       */}
      <span className="rounded-groove bg-paper-3 px-xs py-2xs text-xs text-muted">
        Example
      </span>
    </div>

    <table className="w-full text-sm">
      <caption className="sr-only">
        Five sample opens of a short link, with the time, source, country and
        visitor hash of each
      </caption>
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="w-0 pr-xs pb-2xs text-left font-[400]">
            Time
          </th>
          <th scope="col" className="pr-xs pb-2xs text-left font-[400]">
            From
          </th>
          {/*
           * Country goes below 40rem, as the design drops it: four columns of
           * a sample do not fit a phone, and the point being made here —
           * `3f9ac1` twice, so five clicks are four visitors — is carried by
           * Time and Visitor.
           */}
          <th
            scope="col"
            className="hidden pr-xs pb-2xs text-left font-[400] sm:table-cell"
          >
            Country
          </th>
          <th scope="col" className="w-0 pb-2xs text-right font-[400]">
            Visitor
          </th>
        </tr>
      </thead>
      <tbody>
        {SAMPLE_OPENS.map((open) => (
          <tr
            key={`${open.time}-${open.visitor}`}
            className="border-t border-rule"
          >
            <td className="w-0 py-xs pr-xs font-outlier text-xs whitespace-nowrap tabular">
              {open.time}
            </td>
            {/*
             * `max-w-[10rem]` with an ellipsis is the design's own rule for
             * this column: `news.ycombinator.com` is the one long value, and
             * letting it set the column's width pushed Country and Visitor
             * out to the card's edge with a hand's width of nothing between.
             */}
            <td className="max-w-[10rem] truncate py-xs pr-xs">{open.from}</td>
            <td className="hidden py-xs pr-xs whitespace-nowrap sm:table-cell">
              {open.country}
            </td>
            <td className="w-0 py-xs text-right font-outlier text-xs whitespace-nowrap tabular">
              {open.visitor}
            </td>
          </tr>
        ))}
      </tbody>
    </table>

    <p className="text-xs text-muted">
      Example figures. Each visitor is a one-way hash — no cookies, and no IP
      address is kept. A link’s real record is visible only to whoever made it.
    </p>
  </article>
);

/**
 * The hero's second card: a sample click record, as the design file draws it.
 *
 * The rows are illustration, not live data — nothing on the landing page knows
 * about any link. They are kept exactly as drawn for one reason worth not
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
    className="-mt-lg flex w-[min(94%,30rem)] rotate-[1.4deg] flex-col gap-md justify-self-end rounded-stock bg-cotton px-xl pt-2xl pb-xl shadow-stock"
    aria-labelledby="record-title"
  >
    <h2 id="record-title" className="text-lg tracking-[-0.015em]">
      Opened this morning
    </h2>

    <table className="w-full text-sm">
      <caption className="sr-only">
        Five sample opens of a short link, with the time, source, country and
        visitor hash of each
      </caption>
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="pb-2xs text-left font-[400]">
            Time
          </th>
          <th scope="col" className="pb-2xs text-left font-[400]">
            From
          </th>
          <th scope="col" className="pb-2xs text-left font-[400]">
            Country
          </th>
          <th scope="col" className="pb-2xs text-right font-[400]">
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
            <td className="py-xs font-outlier text-xs tabular">{open.time}</td>
            <td className="py-xs pr-sm">{open.from}</td>
            <td className="py-xs">{open.country}</td>
            <td className="py-xs text-right font-outlier text-xs tabular">
              {open.visitor}
            </td>
          </tr>
        ))}
      </tbody>
    </table>

    <p className="text-xs text-muted">
      Each visitor is a one-way hash. No cookies, and no IP address is kept.
    </p>
  </article>
);

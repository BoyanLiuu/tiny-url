import type { Breakdown } from "@/lib/api/types";

const CLICKS = new Intl.NumberFormat("en-GB");

/**
 * One breakdown: sources, countries or devices.
 *
 * The share is computed here from the row's clicks against the range total,
 * not sent by the API. Two reasons: nothing has to keep a percentage in step
 * with a count, and the tail row the design shows — "Other sources" — is then
 * consistent with the rest by construction rather than by the server
 * remembering to agree.
 *
 * Shares are rounded independently, so they need not sum to exactly 100.
 * That is the honest artefact of rounding each row; forcing the last one to
 * absorb the remainder would make one row quietly wrong instead.
 */
export const BreakdownTable = ({
  title,
  columnLabel,
  rows,
  total,
}: {
  title: string;
  columnLabel: string;
  rows: Breakdown[];
  total: number;
}) => (
  <section className="flex flex-col gap-md">
    <h2 className="text-section">{title}</h2>

    {rows.length === 0 ? (
      <p className="text-sm text-muted">Nothing to show for this range.</p>
    ) : (
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-rule text-xs text-muted">
            <th scope="col" className="py-2xs text-left font-[400]">
              {columnLabel}
            </th>
            <th scope="col" className="py-2xs text-right font-[400]">
              Clicks
            </th>
            <th scope="col" className="py-2xs text-right font-[400]">
              Share
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const share = total === 0 ? 0 : (row.clicks / total) * 100;
            return (
              <tr key={row.name} className="border-b border-rule">
                <td className="py-sm pr-md">
                  <span className="block">{row.name}</span>
                  {/*
                   * The bar is decoration for the number beside it, so it is
                   * hidden rather than read out twice.
                   */}
                  {/*
                   * `app.css`'s `.share`: 6px of rounded ink-2 set 4px down.
                   * At 3px of square ink tight under the name it read as an
                   * underline on the text rather than a bar beside it.
                   */}
                  <span
                    aria-hidden="true"
                    className="mt-2xs block h-[6px] rounded-[2px] bg-ink-2"
                    style={{ width: `${Math.max(share, 1)}%` }}
                  />
                </td>
                <td className="py-sm pr-md text-right align-top tabular">
                  {CLICKS.format(row.clicks)}
                </td>
                <td className="py-sm text-right align-top tabular">
                  {Math.round(share)}%
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    )}
  </section>
);

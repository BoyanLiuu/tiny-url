/**
 * Specimen sheet for the ported design system. Not a product route — it exists
 * so the port can be checked against `hallmark/index.html` by eye, which is the
 * only way to catch a token that resolves but resolves wrong.
 *
 * Delete it when the screens themselves are the better reference.
 */

const SURFACES = [
  ["paper", "bg-paper"],
  ["paper-2", "bg-paper-2"],
  ["paper-3", "bg-paper-3"],
  ["cotton", "bg-cotton"],
  ["desk", "bg-desk"],
  ["rule", "bg-rule"],
  ["rule-2", "bg-rule-2"],
] as const;

const INKS = [
  ["ink", "text-ink"],
  ["ink-2", "text-ink-2"],
  ["muted", "text-muted"],
  ["accent-2", "text-accent-2"],
  ["error", "text-error"],
  ["success", "text-success"],
] as const;

const SCALE = [
  ["display", "text-display"],
  ["display-s", "text-display-s"],
  ["section", "text-section"],
  ["md", "text-md"],
  ["sm", "text-sm"],
  ["xs", "text-xs"],
] as const;

export default function DesignPage() {
  return (
    <main className="container-page flex flex-col gap-2xl py-2xl">
      <header className="flex flex-col gap-xs">
        <h1>Design system</h1>
        <p className="text-sm text-muted">
          Ported from hallmark/tokens.css and hallmark/base.css. Compare against
          the prototype rather than trusting this page.
        </p>
      </header>

      <section className="flex flex-col gap-md">
        <h2>Surfaces</h2>
        <div className="flex flex-wrap gap-md">
          {SURFACES.map(([name, className]) => (
            <div key={name} className="flex flex-col gap-2xs">
              <div
                className={`${className} size-24 rounded-card border border-rule`}
              />
              <span className="text-xs text-muted">{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-md">
        <h2>Ink</h2>
        <div className="flex flex-col gap-2xs">
          {INKS.map(([name, className]) => (
            <p key={name} className={className}>
              {name} — Short links that remember when, not who.
            </p>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-md">
        <h2>Type scale</h2>
        <div className="flex flex-col gap-xs">
          {SCALE.map(([name, className]) => (
            <div key={name} className="flex items-baseline gap-sm">
              <span className="w-24 shrink-0 text-xs text-muted">{name}</span>
              <span className={className}>Short links, counted honestly</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-md">
        <h2>Mono, and tabular figures</h2>
        <p className="font-outlier">tiny-url.vercel.app/Xk3pQ9a</p>
        <table className="text-sm">
          <tbody>
            {[1284, 317, 42, 903].map((n) => (
              <tr key={n}>
                <td className="pr-md text-muted">clicks</td>
                <td className="text-right tabular">{n.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="flex flex-col gap-md">
        <h2>Depth</h2>
        <div className="flex flex-wrap gap-lg">
          <div className="rounded-card bg-cotton p-md text-sm shadow-card">
            shadow-card
          </div>
          <div className="rounded-stock bg-cotton p-md text-sm shadow-stock">
            shadow-stock
          </div>
          <div className="rounded-stock bg-cotton p-md text-sm shadow-stock-lift">
            shadow-stock-lift
          </div>
          <div className="rounded-input bg-paper-2 p-md text-sm shadow-groove">
            shadow-groove
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-md">
        <h2>Focus</h2>
        <p className="text-sm text-muted">
          Tab to each. The ring is 2px of color-focus, offset 2px.
        </p>
        <div className="flex gap-sm">
          <button
            type="button"
            className="rounded-input bg-ink px-md py-xs text-sm text-cotton"
          >
            Shorten
          </button>
          <input
            className="rounded-input border border-rule-2 bg-cotton px-md py-xs text-sm"
            placeholder="https://example.com/a/very/long/address"
          />
        </div>
      </section>
    </main>
  );
}

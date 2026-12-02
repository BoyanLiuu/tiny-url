import NextLink from "next/link";

/**
 * The design's own below-hero section: what a click leaves behind.
 *
 * One of its four lines is corrected. The design says a visitor is "a hash of
 * their address with a salt that changes every day, so the same person counts
 * once a day" — which describes the rotating salt this design rejected. The
 * pepper is constant, deliberately, so a unique count holds over any range
 * rather than resetting at midnight; the same wording was corrected on the
 * analytics page's caption. See the decision log.
 */
const FACTS = [
  {
    term: "Kept",
    detail:
      "The time, the site it came from, the country and the kind of device.",
  },
  {
    term: "Counted once",
    detail:
      "A visitor is a one-way hash of their address and a secret that never leaves the server, so the same person counts once over any range and cannot be followed between links.",
  },
  { term: "Never kept", detail: "Names, cookies or IP addresses." },
  {
    term: "Always a 302",
    detail:
      "Browsers don’t cache the redirect, so every click is counted and you can change where a link goes.",
  },
] as const;

/**
 * `app.css`'s own shape for this section, which the first build of it missed:
 * a heading held on five columns with the action under it, and the facts as a
 * ruled list on the other six — not four equal cards of grey text in a row.
 * The difference is what makes it read as a page of a document rather than a
 * strip of features: each fact is a line in a ledger, with its term in a
 * 12rem column and the rule above it closing the one before.
 */
export const HomeFacts = () => (
  <section aria-labelledby="facts-title" className="border-t border-rule">
    <div className="gap-columns container-page grid items-start py-3xl lg:grid-cols-12">
      <div className="flex flex-col items-start gap-lg lg:col-span-5">
        {/* A step below `4xl` on a phone, where the h1 is `4xl` too — the
            same reason as the showcase heading above. */}
        <h2 id="facts-title" className="max-w-[14ch] text-3xl sm:text-4xl">
          What one click leaves behind
        </h2>
        <NextLink href="/dashboard" className="btn-card no-underline">
          Sign in to see yours
        </NextLink>
      </div>

      <dl className="grid max-lg:pt-xl lg:col-span-6 lg:col-start-7">
        {FACTS.map((fact) => (
          // The term beside its detail once there is room for two columns,
          // stacked tight below — `app.css` drops to one column at 40rem and
          // closes the gap to 4px, so the pair still reads as one entry.
          <div
            key={fact.term}
            className="grid gap-2xs border-t border-rule py-md last:border-b sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-lg"
          >
            <dt className="font-[600]">{fact.term}</dt>
            <dd className="m-0 text-ink-2">{fact.detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  </section>
);

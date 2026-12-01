import { OpenedThisMorning } from "@/components/opened-this-morning";
import { ShortenHero } from "@/components/shorten-hero";
import { MOCK_HOST } from "@/lib/api/mock";

/**
 * The sample link the hero shows before anyone has shortened anything. Once
 * they have, the same card carries their own link instead.
 */
const SAMPLE_SHORT_URL = `https://${MOCK_HOST}/Xk3pQ9a`;

/**
 * A Server Component: everything here is static text, and the only
 * interactive part is the island `ShortenHero` owns. Measurements are the
 * design file's — hallmark/app.css `.home-hero`.
 */
export default function Home() {
  return (
    <main className="grid min-h-[calc(100dvh-4rem)] items-center py-2xl">
      <ShortenHero
        sampleShortUrl={SAMPLE_SHORT_URL}
        heading={
          <h1 className="max-w-[12ch] text-7xl leading-[1.02]">
            Short links that remember when, not&nbsp;who.
          </h1>
        }
        lead={
          <p className="max-w-[34ch] text-lg text-ink-2">
            Paste a long link, share the short one, and see when it’s opened.
          </p>
        }
        record={<OpenedThisMorning />}
      />
    </main>
  );
}

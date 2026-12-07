import { HomeFacts } from "@/components/home-facts";
import { OpenedThisMorning } from "@/components/opened-this-morning";
import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";

import { ShortenHero } from "@/components/shorten-hero";
import { ShowcaseLinks } from "@/components/showcase-links";
import { ShowcaseStats } from "@/components/showcase-stats";
import { shortOrigin } from "@/lib/links/short-host";

/**
 * The sample link the hero shows before anyone has shortened anything. Once
 * they have, the same card carries their own link instead.
 *
 * A REAL, WORKING LINK, not the invented `Xk3pQ9a` this used to be. It points
 * at the project's own README, which was chosen for a reason worth keeping:
 * the raw address is 57 characters against this card's 25, so the saving is
 * visible at a glance. The repository root would have been 37 characters —
 * shortened to 25 it reads as barely a saving, which undersells the product on
 * the one screen meant to sell it.
 *
 * IT MUST STAY AN OWNED LINK. An anonymous link carries §3's 30-day ceiling,
 * so a sample created without a session would start answering 410 on this page
 * a month later and then be deleted by the expiry sweep, which only removes
 * ownerless links. Owned, it has no expiry and the sweep never sees it.
 */
const SAMPLE_SHORT_URL = `${shortOrigin()}/code-source`;

/**
 * A Server Component. NOT ALL STATIC ANY MORE — it reads the session, which is
 * a runtime read, so `/` is `◐ Partial Prerender` rather than `○ Static`. The
 * shell is still prerendered; what the session changes is three strings and a
 * field inside the form, which the form fills in itself once the promise this
 * page hands it settles. Measurements are the design file's — hallmark/app.css
 * `.home-hero`.
 *
 * Below the hero, in this order: what you get, then what it costs you. The
 * design puts its facts section immediately after the hero; the two product
 * samples go in front of it so the privacy promise closes the page rather than
 * interrupting it, and so the first thing below the fold is the product.
 *
 * Both samples are illustrations with nothing to click. A landing page that
 * offers a dead copy button teaches a visitor the product is broken, so there
 * are no controls in either — the real ones are a sign-in away.
 */
export default function Home() {
  return (
    // One landmark for the page, not one for the hero: a reader who jumps to
    // the main content should land above everything, and two thirds of this
    // page sat outside it.
    <main>
      {/*
       * `min-h` only once there is room for two columns. Below that the hero
       * is as tall as its content — a full viewport of hero on a phone is a
       * screen the reader has to scroll past before the product appears, and
       * `app.css` drops it at the same breakpoint for the same reason.
       */}
      <div className="grid items-center py-xl sm:py-2xl lg:min-h-[calc(100dvh-var(--bar-height))]">
        <ShortenHero
          sampleShortUrl={SAMPLE_SHORT_URL}
          /*
           * AN UNAWAITED PROMISE, NOT AN AWAITED BOOLEAN, AND THAT IS THE
           * WHOLE POINT.
           *
           * The first version of this wrapped the hero in `<Suspense>` with a
           * signed-out copy of itself as the fallback. A review found what
           * that costs: a fallback and the content that replaces it are two
           * different trees, so when the session resolved React REMOUNTED the
           * form and discarded the url, the alias, the title, the date, the
           * open disclosure and any link already made. The signed-out form
           * ships in the prerendered shell, so it is paintable and typeable
           * before the swap — the window is real, and wider on a slow
           * connection. I had told Boyan the opposite: that typed input
           * survives because only a prop changes. It does not.
           *
           * Passing the promise keeps the form mounted exactly once. The three
           * things that depend on the session each stream into their own small
           * boundary inside the form, so the URL field and the submit button —
           * the landing page's actual job — are usable from first paint and
           * never re-created.
           */
          signedIn={auth()
            .then(({ userId }) => userId !== null)
            .catch(() => false)}
          heading={
            // `app.css`'s own steps: 4xl under 40rem, 6xl under 60rem, 7xl
            // above. At 7xl on a phone the heading alone was most of the
            // screen and still overflowed it.
            <h1 className="max-w-[12ch] text-4xl leading-[1.02] sm:text-6xl lg:text-7xl">
              Short links that remember when, not&nbsp;who.
            </h1>
          }
          lead={
            <p className="max-w-[34ch] text-md text-ink-2 sm:text-lg">
              Paste a long link, share the short one, and see when it’s opened.
            </p>
          }
          record={<OpenedThisMorning />}
        />
      </div>

      {/*
       * The rule is on the full-width element and the padding inside it, the
       * way both headers do it. On `container-page` it stops at 1440px plus
       * gutters, lining up with neither the window edge nor the text.
       */}
      <section
        aria-labelledby="showcase-title"
        className="border-t border-rule"
      >
        <div className="container-page flex flex-col gap-xl py-3xl">
          {/*
           * The same head as the facts section below — a heading on five
           * columns, its prose on the other six. Two sections built to two
           * different shapes read as two pages stapled together; built to one
           * they read as a document.
           */}
          <div className="gap-columns grid items-start lg:grid-cols-12">
            {/*
             * A step below the `4xl` the design sets, until there is room for
             * the heading above to grow past it. On a phone the h1 drops to
             * `4xl` too — the design's own step — and a section heading the
             * same size as the page's reads as a second page starting.
             */}
            <h2
              id="showcase-title"
              className="max-w-[16ch] text-3xl sm:text-4xl lg:col-span-5"
            >
              Every link, and what each one did
            </h2>
            {/*
             * The samples are owned up to here rather than in a line under
             * the panels. A note beneath a picture is a caption apologising
             * for it; in the paragraph that introduces them it is just what
             * they are.
             */}
            <p className="text-ink-2 max-lg:pt-md lg:col-span-6 lg:col-start-7">
              Signing in keeps every link in one place — what it is called,
              where it points, how often it has been opened, whether it is still
              live. Open one and the same clicks break down by day, source,
              country and device. Both panels below are made up.
            </p>
          </div>

          {/*
           * `min-w-0` on each panel: they are grid items, and a grid item's
           * default `min-width: auto` is its own min-content — a sample
           * table's widest unbreakable cell — which beats the track and
           * pushes the panel past the viewport on a phone.
           */}
          <div className="grid gap-xl lg:grid-cols-2 lg:items-start">
            <div className="flex min-w-0 flex-col gap-sm">
              <h3 className="text-title">Your links</h3>
              <ShowcaseLinks />
            </div>

            <div className="flex min-w-0 flex-col gap-sm">
              <h3 className="text-title">One link’s clicks</h3>
              <ShowcaseStats />
            </div>
          </div>
        </div>
      </section>

      <HomeFacts />
    </main>
  );
}

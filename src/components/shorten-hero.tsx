"use client";

import { useState } from "react";

import { ShortLinkCard } from "@/components/short-link-card";
import type { CreateLinkResult } from "@/lib/api/types";
import { ShortenForm } from "@/components/shorten-form";

/**
 * The hero's layout, and the client island inside it.
 *
 * It owns the one piece of state the page has: the short URL a successful
 * shorten produces, which the form writes and the card reads. The form and
 * the card sit in different columns, so the component that holds that state
 * has to be the one that lays the columns out.
 *
 * Everything static — the heading, the lead, the sample click table — arrives
 * as already-rendered nodes from the Server Component page. React nodes cross
 * the boundary; a render prop would not, because functions are not
 * serializable. Composing it this way keeps the landing page's text in the
 * HTML instead of shipping it as JavaScript.
 */
export const ShortenHero = ({
  sampleShortUrl,
  heading,
  lead,
  record,
  signedIn,
}: {
  sampleShortUrl: string;
  heading: React.ReactNode;
  lead: React.ReactNode;
  record: React.ReactNode;
  /** Unawaited, so the form mounts once; see the page's comment. */
  signedIn: Promise<boolean>;
}) => {
  const [created, setCreated] = useState<CreateLinkResult | null>(null);

  return (
    <div className="gap-columns container-page grid grid-cols-1 items-center lg:grid-cols-12">
      {/* `app.css` tightens this to `--space-md` below 40rem: stacked, the
          hero is already as tall as its content and 24px between three blocks
          is 24px of the product pushed off the screen. */}
      <div className="flex flex-col gap-md sm:gap-lg lg:col-span-6">
        {heading}
        {lead}
        <ShortenForm onShortened={setCreated} signedIn={signedIn} />
      </div>

      <div className="relative grid content-center lg:col-span-6 lg:min-h-[36rem]">
        {/*
         * `key` on the address, so a second shorten gets a FRESH card rather
         * than the old one holding its state. Without it the previous link's
         * QR panel stayed open under the new address — a picture that scans to
         * somewhere the card no longer names — and "Copied" lingered from a
         * link that is no longer on screen.
         *
         * A key rather than an effect that resets both: resetting state in an
         * effect is the pattern React's own lint rule rejects, and "a new link
         * is a new card" is the honest description of what is happening.
         */}
        <ShortLinkCard
          key={created?.shortUrl ?? sampleShortUrl}
          shortUrl={created?.shortUrl ?? sampleShortUrl}
          qrSvg={created?.qrSvg}
          label={created === null ? "An example short link" : "Your short link"}
          example={created === null}
        />

        {record}
        {/*
         * THE `+` PREVIEW, SHOWN ONLY ON THE SAMPLE.
         *
         * It is the one claim on this page a stranger can verify for
         * themselves without an account: the stats are owner-only, so a
         * visitor who follows the example link sees a redirect and nothing
         * else — but `+` is public, and it answers the question people
         * actually have about a short link, which is "where does this go".
         *
         * Hidden once they have made their own link, because by then the page
         * has something better to talk about than a feature tour.
         *
         * BELOW BOTH CARDS, NOT BETWEEN THEM. The design overlaps the slip and
         * the record deliberately — the record carries `sm:-mt-lg` and sits on
         * top — so a paragraph placed between them is painted over on desktop.
         * Measured in a screenshot: the last line read "Looking is not a
         * visit, so it records" and then vanished under the card. It stacked
         * fine on a phone, which is why only looking at one width would have
         * missed it.
         */}
        {created === null && (
          <p className="max-w-[34ch] text-sm text-muted">
            Not sure where a short link goes? Add a{" "}
            <span className="font-outlier text-ink">+</span> to see first —{" "}
            <a
              href={`${sampleShortUrl}+`}
              className="font-outlier link-rule"
              target="_blank"
              rel="noopener"
            >
              {sampleShortUrl.replace(/^https?:\/\//, "")}+
            </a>
            . Looking is not a visit, so it records no click.
          </p>
        )}
      </div>
    </div>
  );
};

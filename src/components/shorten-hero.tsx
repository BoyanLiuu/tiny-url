"use client";

import { useState } from "react";

import { ShortLinkCard } from "@/components/short-link-card";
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
}: {
  sampleShortUrl: string;
  heading: React.ReactNode;
  lead: React.ReactNode;
  record: React.ReactNode;
}) => {
  const [shortUrl, setShortUrl] = useState<string | null>(null);

  return (
    <div className="gap-columns container-page grid grid-cols-1 items-center lg:grid-cols-12">
      {/* `app.css` tightens this to `--space-md` below 40rem: stacked, the
          hero is already as tall as its content and 24px between three blocks
          is 24px of the product pushed off the screen. */}
      <div className="flex flex-col gap-md sm:gap-lg lg:col-span-6">
        {heading}
        {lead}
        <ShortenForm onShortened={setShortUrl} />
      </div>

      <div className="relative grid content-center lg:col-span-6 lg:min-h-[36rem]">
        <ShortLinkCard shortUrl={shortUrl ?? sampleShortUrl} />
        {record}
      </div>
    </div>
  );
};

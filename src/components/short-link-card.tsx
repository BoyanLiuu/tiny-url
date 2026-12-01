"use client";

import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const CONFIRMATION_MS = 2500;

/**
 * The card the hero shows, and the card a successful shorten writes into.
 *
 * It carries the short link and nothing else. The prototype drew a destination
 * line beneath it but never updated it on submit, so after shortening it
 * showed your link above the sample's destination. It is also no use as
 * confirmation: a destination long enough to be worth shortening truncates to
 * something unreadable, and `Open the link` verifies it properly.
 */
export const ShortLinkCard = ({ shortUrl }: { shortUrl: string }) => {
  const [confirmation, setConfirmation] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setConfirmation("Copied");
    } catch {
      // A denied clipboard permission, or an insecure context where
      // `navigator.clipboard` is absent. Silence would read as a broken
      // button, and telling them to press Ctrl+C would be worse — nothing is
      // selected, so it would copy nothing. The link is on screen, so point
      // at that.
      setConfirmation("Couldn’t copy — select the link above");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setConfirmation(""), CONFIRMATION_MS);
  };

  // The confirmation clears itself on a timer, so a card unmounted inside that
  // window leaves a pending callback behind.
  useEffect(() => () => clearTimeout(timer.current), []);

  const { host, path } = splitShortUrl(shortUrl);

  return (
    <article
      className="relative z-10 flex w-[min(100%,32rem)] rotate-[-1.6deg] flex-col gap-md justify-self-start rounded-stock bg-cotton p-xl shadow-stock"
      aria-label="Your short link"
    >
      <span className="text-xs text-muted">Your short link</span>

      <span
        className="absolute top-lg right-xl origin-left rotate-[-4deg] font-display text-4xl leading-none font-[600] tracking-[-0.01em] text-paid"
        aria-hidden="true"
      >
        Live
      </span>

      {/*
       * Each part is non-breaking so a line can only break at the slash
       * between them. `tiny-url.vercel.app` is 19 characters against the
       * design's 11-character placeholder host, so the whole URL no longer
       * fits one line at this size — and left to wrap freely it splits at the
       * hyphen in `tiny-url`, which reads as if the address contains a break.
       */}
      <p className="font-outlier text-2xl tracking-[-0.02em] text-print">
        <span className="whitespace-nowrap text-muted">{host}/</span>
        <span className="whitespace-nowrap">{path}</span>
      </p>

      <div className="h-px bg-rule" aria-hidden="true" />

      <div className="flex items-center gap-md">
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-2xs rounded-input border-rule-2 bg-paper px-sm py-2xs text-sm"
        >
          <Copy aria-hidden="true" className="size-[14px]" />
          Copy
        </button>
        <a
          href={shortUrl}
          target="_blank"
          rel="noopener"
          className="text-sm underline"
        >
          Open the link
        </a>
        <span className="text-xs text-muted" role="status">
          {confirmation}
        </span>
      </div>
    </article>
  );
};

/** Splits for display only — the host is muted so the code reads first. */
const splitShortUrl = (shortUrl: string) => {
  try {
    const url = new URL(shortUrl);
    return { host: url.host, path: url.pathname.replace(/^\//, "") };
  } catch {
    return { host: "", path: shortUrl };
  }
};

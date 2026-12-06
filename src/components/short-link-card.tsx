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
export const ShortLinkCard = ({
  shortUrl,
  qrSvg,
  label = "Your short link",
  example = false,
}: {
  shortUrl: string;
  /**
   * True while this is the illustrative link, before the visitor has shortened
   * anything.
   *
   * It drives two things, and the second was the actual defect: the card gains
   * an `Example` chip, and it LOSES the `Live` stamp. `Live` is a claim about
   * a real link's state, and it was being made by an illustration — so the
   * only thing separating the example from a visitor's own result was six
   * words of small grey type, and people read the stamp instead.
   */
  example?: boolean;
  /**
   * What the card calls itself. Defaults to the owner's reading.
   *
   * The sample state overrides it: before anyone shortens anything this card
   * shows a REAL link that is not the visitor's, and calling that "Your short
   * link" told them something untrue about the first thing on the page.
   */
  label?: string;
  /**
   * SVG markup the server rendered on create. Absent on the sample card,
   * which is why the toggle below only exists once there is a real link —
   * offering a QR code for a made-up address would be a dead control, which
   * is the thing this page is careful not to do anywhere else.
   */
  qrSvg?: string;
}) => {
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
      // Less rotation and less padding on a narrow screen, per `app.css`: a
      // full-width card turned 1.6 degrees puts its own corners outside the
      // viewport, which `overflow-x: clip` then silently cuts off.
      // `min-w-0` because this is a grid item, and a grid item's default
      // `min-width: auto` is its min-content width — which here is the short
      // URL on one unbroken line. That beat `w-full` and pushed the card 51px
      // past the viewport, where `overflow-x: clip` quietly cut it off.
      // `@container` so the address below sizes itself off the card rather
      // than off the window. The two are not the same thing: at 1024px the
      // window is wide enough for the hero's two columns, which makes this
      // card *narrower* than it is on a 900px phone-shaped window, and a
      // viewport breakpoint sized the type up exactly where the card got
      // smaller — the address then ran out past its own edge.
      className="@container relative z-10 flex w-full min-w-0 rotate-[-1deg] flex-col gap-sm justify-self-start surface-stock p-lg sm:w-[min(100%,32rem)] sm:rotate-[-1.6deg] sm:gap-md sm:p-xl"
      aria-label={label}
    >
      <span className="text-xs text-muted">{label}</span>

      {/*
       * `pressed` is the design's letterpress filter — ink knocked through by
       * the grain of the stock, with a darker edge half a pixel down. It was
       * the one flourish the port left as plain coloured type.
       */}
      {example ? (
        /*
         * The same chip the record card beside this one uses, so the two
         * illustrations are marked the same way and a reader learns the
         * convention once.
         */
        <span className="rounded-groove absolute top-md right-lg bg-paper-3 px-xs py-2xs text-xs text-muted sm:top-lg sm:right-xl">
          Example
        </span>
      ) : (
        <span
          className="absolute top-md right-lg pressed origin-left rotate-[-4deg] font-display text-2xl leading-none tracking-[-0.01em] sm:top-lg sm:right-xl sm:text-4xl"
          aria-hidden="true"
        >
          Live
        </span>
      )}

      {/*
       * Each part is non-breaking so a line can only break at the slash
       * between them. `tiny-url.vercel.app` is 19 characters against the
       * design's 11-character placeholder host, so the whole URL no longer
       * fits one line at this size — and left to wrap freely it splits at the
       * hyphen in `tiny-url`, which reads as if the address contains a break.
       */}
      {/*
       * Sized off the card, in three steps. The design takes its address to
       * `--text-xl` on a phone, but its host is `pmk.example` — eleven
       * characters against our nineteen — so each step here is the width at
       * which our host, which is the one run that must not break, still fits
       * the card's content box: 28rem of card for `2xl`, 24rem for `xl`.
       */}
      <p className="mt-lg font-outlier text-lg tracking-[-0.02em] sm:mt-0 @[24rem]:text-xl @[28rem]:text-2xl">
        {/*
         * Unbreakable until the host alone is wider than the card, and then
         * broken anywhere: a hyphen-split address reads badly, but a clipped
         * one reads as broken.
         */}
        <span className="text-muted @max-[19rem]:break-all @[19rem]:whitespace-nowrap">
          {host}/
        </span>
        <span className="whitespace-nowrap">{path}</span>
      </p>

      <div className="h-px bg-rule" aria-hidden="true" />

      <div className="flex flex-wrap items-center gap-md">
        {/*
         * The design's secondary: a card of stock, not a flat rectangle. The
         * old classes asked for `border-rule-2` with no border *width* beside
         * it, so the button had no border at all — a colour set on nothing.
         */}
        <button type="button" onClick={copy} className="btn-sm btn-card">
          <Copy aria-hidden="true" className="size-[16px]" />
          Copy
        </button>
        {/* The row's other control is 40px, so this one takes the same height
            rather than being a 21px line of text beside it — level with the
            button, and a target a thumb can hit. */}
        <a
          href={shortUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-[var(--control)] items-center text-sm link-rule"
        >
          Open the link
        </a>
        <span className="text-xs text-muted" role="status">
          {confirmation}
        </span>
      </div>

      {/*
       * ALWAYS SHOWN, NOT BEHIND A TOGGLE, which reverses the earlier choice.
       *
       * The toggle was defended as protecting the card's composition — the
       * address is its subject and a scannable code is the biggest thing on
       * it. What that reasoning missed is what the toggle did to the PAGE: the
       * hero is `grid items-center`, so growing the card re-centres the whole
       * left column, and opening the code slid the heading, the form and its
       * help text downward under the reader's cursor. A control whose only
       * effect is to move the rest of the page is worse than the layout it was
       * protecting.
       *
       * It only renders for a real link — `qrSvg` is absent on the example —
       * so the card still has two heights. That transition happens once, on
       * submit, when the reader is looking at the card rather than at the form.
       *
       * `dangerouslySetInnerHTML` because the markup is an SVG this server
       * rendered from a URL it issued seconds ago, never anything a visitor
       * typed: `qrcode` emits paths from the encoded bytes, and the address is
       * not interpolated into the markup. The alternative is parsing an SVG in
       * the browser to rebuild it as React elements, which trusts the same
       * string by a longer route.
       */}
      {qrSvg !== undefined && (
        <div className="flex flex-col items-start gap-2xs">
          <div
            className="w-[min(100%,10rem)] rounded-input border border-rule bg-paper"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <p className="text-xs text-muted">Scan to view the link</p>
        </div>
      )}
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

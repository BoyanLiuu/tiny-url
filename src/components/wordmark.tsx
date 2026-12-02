import Link from "next/link";

/**
 * The mark is the prototype's own glyph — a minus inside a rounded square,
 * standing for the long address made short.
 */
const Mark = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]">
    <rect
      x="3"
      y="3"
      width="18"
      height="18"
      rx="5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path d="M8 12h8" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const Wordmark = () => (
  <Link
    href="/"
    // 44px of row for a thumb, and the design's own hover: the mark and the
    // name lighten together rather than one of them underlining.
    className="flex min-h-[44px] items-center gap-xs no-underline transition-colors hover:text-ink-2"
    aria-label="tiny-url, home"
  >
    <Mark />
    <span className="font-display text-title font-[600] tracking-[-0.03em]">
      tiny-url
    </span>
  </Link>
);

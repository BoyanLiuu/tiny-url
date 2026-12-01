import Link from "next/link";

/**
 * The wordmark's mark is the prototype's own glyph — a minus inside a rounded
 * square, standing for the long address made short.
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

export const SiteHeader = () => (
  <header className="border-b border-rule bg-paper">
    <div className="container-page flex h-16 items-center justify-between">
      <Link
        href="/"
        className="flex items-center gap-xs no-underline"
        aria-label="tiny-url, home"
      >
        <Mark />
        <span className="font-display text-title font-[600] tracking-[-0.03em]">
          tiny-url
        </span>
      </Link>

      {/* Clerk's own component replaces this at step 7; it is a link until then. */}
      <Link
        href="/dashboard"
        className="rounded-input border-rule-2 bg-cotton px-md py-2xs text-sm no-underline shadow-stock"
      >
        Sign in
      </Link>
    </div>
  </header>
);

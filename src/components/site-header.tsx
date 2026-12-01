import Link from "next/link";

import { Wordmark } from "@/components/wordmark";

export const SiteHeader = () => (
  <header className="border-b border-rule bg-paper">
    <div className="container-page flex h-16 items-center justify-between">
      <Wordmark />

      {/* Clerk's own component replaces this at step 7; it is a link until then. */}
      <Link
        href="/dashboard"
        className="rounded-input border border-rule-2 bg-cotton px-md py-2xs text-sm no-underline shadow-stock"
      >
        Sign in
      </Link>
    </div>
  </header>
);

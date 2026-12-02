import Link from "next/link";

import { Wordmark } from "@/components/wordmark";

export const SiteHeader = () => (
  <header className="border-b border-rule bg-paper">
    <div className="container-page flex h-[var(--bar-height)] items-center justify-between">
      <Wordmark />

      {/* Clerk's own component replaces this at step 7; it is a link until then. */}
      <Link href="/dashboard" className="btn-sm btn-card no-underline">
        Sign in
      </Link>
    </div>
  </header>
);

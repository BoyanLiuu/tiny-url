import Link from "next/link";

import { Wordmark } from "@/components/wordmark";

export const SiteHeader = () => (
  <header className="border-b border-rule bg-paper">
    <div className="container-page flex h-[var(--bar-height)] items-center justify-between">
      <Wordmark />

      {/*
       * To Clerk's own sign-in screen, which §7 says is prebuilt rather than a
       * screen of ours — the design draws one (`ux-03-sign-in.png`) and it is
       * deliberately not built. It pointed at `/dashboard` while there was no
       * auth to reach.
       *
       * A plain `Link` and not Clerk's `<SignInButton>`: that needs
       * `ClerkProvider`, and this header renders on the homepage, which is
       * where the provider is deliberately absent.
       */}
      <Link href="/sign-in" className="btn-sm btn-card no-underline">
        Sign in
      </Link>
    </div>
  </header>
);

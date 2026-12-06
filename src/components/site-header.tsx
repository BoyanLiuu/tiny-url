import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";

import { Wordmark } from "@/components/wordmark";

/**
 * The marketing header. ARCHITECTURE §7, §9.
 *
 * THE RIGHT-HAND SLOT READS THE SESSION, WHICH IT DID NOT BEFORE. It was a
 * hardcoded `Sign in` link, so a signed-in visitor returning to the homepage
 * was invited to sign in again — and the one route that exists to take them
 * somewhere useful offered them the thing they had already done.
 *
 * The plan's `## Settled` list describes this cost as "a signed-in visitor
 * sees `Sign in` until auth resolves on the client", which understates it:
 * `ClerkProvider` is deliberately absent on this route, so there was no client
 * auth here to resolve and it never changed.
 *
 * `auth()` FROM `@clerk/nextjs/server`, WHICH NEEDS NO PROVIDER. That is what
 * makes this fixable without undoing the provider placement — the reason it is
 * absent still holds: the provider fetches Clerk's browser scripts from
 * Clerk's own origin, and this header renders on `/`, on `/:slug`'s error
 * pages and on the preview, which serve people who will never have an account.
 *
 * INSIDE `<Suspense>` WITH A FALLBACK, because `cacheComponents` is on and a
 * session is a runtime read: the fallback IS the prerendered shell. So the
 * static homepage stays static and only this slot streams — and the fallback
 * is the signed-out state, which is both the common case and the correct
 * answer while the session is still unknown.
 */
const SignInLink = () => (
  <Link href="/sign-in" className="btn-sm btn-card no-underline">
    Sign in
  </Link>
);

/**
 * `Your links` rather than the account name or an avatar.
 *
 * The name would need `currentUser()`, a second round trip to Clerk for a
 * string this header has nowhere to put — the dashboard's own header already
 * shows who you are. What a returning visitor wants from this slot is the way
 * back to their links, so that is what it says.
 */
const Account = async () => {
  /*
   * `auth()` THROWS WHERE `clerkMiddleware()` HAS NOT RUN, and on this header
   * that is a deliberate configuration rather than a mistake.
   *
   * `proxy.ts` is an allowlist: it covers `/` so this works on the landing
   * page, and deliberately excludes `/missing`, `/ended` and `/preview/:slug`
   * — which render this same header, and which the redirect fetches over
   * loopback to serve its 404 and 410 bodies. Middleware on those would put a
   * session lookup back on the product's hot path.
   *
   * So the throw is expected on exactly those routes, and swallowing it is
   * right: an unhandled one would break the redirect's error pages, and a
   * reader who landed on a 404 from someone else's short link has no use for
   * a link to "your links" anyway.
   */
  let userId: string | null = null;
  try {
    ({ userId } = await auth());
  } catch {
    return <SignInLink />;
  }

  if (userId === null) return <SignInLink />;

  return (
    <Link href="/dashboard" className="btn-sm btn-ink no-underline">
      Your links
    </Link>
  );
};

export const SiteHeader = () => (
  <header className="border-b border-rule bg-paper">
    <div className="container-page flex h-[var(--bar-height)] items-center justify-between">
      <Wordmark />

      <Suspense fallback={<SignInLink />}>
        <Account />
      </Suspense>
    </div>
  </header>
);

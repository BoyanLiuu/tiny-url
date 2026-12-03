import { ClerkProvider } from "@clerk/nextjs";

/*
 * The provider lives here, not in the root layout.
 *
 * `ClerkProvider` loads Clerk's browser scripts from the Clerk instance's own
 * origin, so wherever it renders, that origin is fetched. At the root — where
 * `clerk init` puts it — that meant every route, including the `/:slug`
 * redirect and the `/:slug+` preview, both of which exist for recipients who
 * will never have an account and who in the preview's case are there because
 * they do not trust the link.
 *
 * Scoping it to the two routes that render Clerk's own components keeps every
 * other page on our origin alone. Nothing else misses it: `auth()` and
 * `currentUser()` from `@clerk/nextjs/server` need no provider.
 *
 * Duplicated in the sibling rather than hoisted: the only common ancestor of
 * `/sign-in` and `/sign-up` is the root layout, which is the placement this
 * exists to avoid. Same call as cadence, which also found six lines twice
 * cheaper than a route group whose purpose needs explaining.
 */
export default function ClerkUiLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ClerkProvider>{children}</ClerkProvider>;
}

import { ClerkProvider } from "@clerk/nextjs";
import { currentUser } from "@clerk/nextjs/server";
import { Suspense } from "react";

import { AppHeader, AppHeaderChrome } from "@/components/app-header";

/**
 * The dashboard's own shell. The design replaces the marketing header here
 * with tabs and the account, so the two headers live in two layouts rather
 * than one header branching on the route.
 *
 * `ClerkProvider` IS HERE AND NOT AT THE ROOT, which is the placement that
 * matters. The provider loads Clerk's browser scripts from Clerk's origin
 * wherever it renders; at the root that meant the `/:slug` redirect and the
 * `/:slug+` preview, both of which serve recipients who will never have an
 * account — and the preview's whole audience is people who do not trust the
 * link they were sent. Here it is unavoidable and appropriate: this is the
 * signed-in area, and `Sign out` has to actually sign you out.
 *
 * Cadence scopes it to `/sign-in` and `/sign-up` alone because its app bar
 * prints the reader's name as server-rendered text and offers no sign-out.
 * This design draws an account control, so the dashboard needs it too.
 */
export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  return (
    <ClerkProvider>
      {/*
       * Two reads behind two boundaries. `cacheComponents` is on, so
       * `usePathname` and `currentUser()` are both runtime data and neither
       * can be read outside a `<Suspense>` with a fallback — the fallback IS
       * the prerendered shell.
       */}
      <Suspense fallback={<AppHeaderChrome pathname={null} account={null} />}>
        <DashboardHeader />
      </Suspense>
      {children}
    </ClerkProvider>
  );
}

/**
 * Reads the account server-side and hands it to the header as plain strings.
 *
 * The name and initials are not secrets, and sending them as props keeps the
 * header's markup the design's rather than Clerk's `<UserButton />` — which
 * §7 is explicit about: Clerk's prebuilt components are for the sign-in
 * screen, not for the chrome.
 */
const DashboardHeader = async () => {
  /*
   * NO `auth.protect()` HERE — it lives in `proxy.ts`. Called from inside this
   * boundary it could not redirect: the shell had already been sent, so a
   * signed-out visitor got 200 and 44KB of dashboard with a one-second meta
   * refresh behind it. Middleware runs before any HTML.
   */
  const user = await currentUser();
  const name = user === null ? null : displayName(user);

  return (
    <AppHeader
      // No account when there is no user, and also when there is a user with
      // no name worth showing: an avatar with nothing in it is worse than no
      // avatar.
      account={name === null ? null : { name }}
    />
  );
};

/**
 * A name to show, or null when there is none worth showing.
 *
 * `fullName` is null for a provider that gave no name, so it falls back to the
 * username and then the email's local part. NULL RATHER THAN `""` at the end:
 * an empty string is a truthy account object with nothing in it, which drew
 * the empty avatar circle that `app-header.test.tsx` has a test against. The
 * header renders no account at all instead.
 */
const displayName = (user: {
  fullName: string | null;
  username: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
}): string | null => {
  const candidate =
    user.fullName ??
    user.username ??
    user.primaryEmailAddress?.emailAddress.split("@")[0] ??
    null;

  return candidate === null || candidate.trim() === "" ? null : candidate;
};

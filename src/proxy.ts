import { clerkMiddleware } from "@clerk/nextjs/server";

/*
 * Clerk's middleware, and nothing else. ARCHITECTURE §5, §7.
 *
 * `proxy.ts`, not `middleware.ts`: Next 16 renamed it. The plan says Clerk
 * "shares `middleware.ts` with the redirect's" — there is no shared file, and
 * no middleware at all until this one. The redirect became a route handler at
 * step 5, because Prisma needs TCP and the edge runtime has none.
 *
 * AN ALLOWLIST, NOT CLERK'S GENERATED DENYLIST, and this is the one change
 * worth understanding. The generated matcher runs on everything that is not a
 * static file, which here means it ran on `/:slug` — the product's only hot
 * path. Measured before changing it: a request to `/runtime-doc` came back
 * carrying `x-clerk-auth-status: signed-out` and
 * `x-clerk-auth-reason: dev-browser-missing`. So every recipient of every
 * short link paid for a session lookup the redirect never reads, and was told
 * which auth provider the site uses while they were at it.
 *
 * The plan warned about exactly this. It is sharper here than in a normal app
 * because the root namespace belongs to slugs: there is no prefix to exclude,
 * so the only safe direction is to name the routes that DO need a session.
 *
 * ONE ROUTE IS PROTECTED HERE AND NOTHING ELSE IS. Clerk 7 inverted the old
 * default — every route is public unless something calls `auth.protect()` — so
 * there is no allowlist of public routes to get wrong, only the one screen a
 * session buys. AUTHORIZATION is still elsewhere: §7's explicit
 * `clerk_user_id` filter in every query, with RLS as the backstop rather than
 * the model. This is the coarse gate, not the rule.
 *
 * AND THAT GATE BELONGS IN MIDDLEWARE, which is the second thing this file
 * learned the hard way. It was first done with `auth.protect()` inside the dashboard layout's
 * Suspense boundary — which cannot become a redirect, because by the time it
 * runs the shell has been sent. Measured: a signed-out request answered 200
 * with 44KB of dashboard, its chrome four times over, and a one-second META
 * REFRESH to the sign-in page. The visitor sat looking at a dashboard they
 * could not use, and the status said everything was fine.
 *
 * Middleware runs before any HTML, so here it is a real 307 with a
 * `redirect_url` back. The comment in the layout claimed this outcome while
 * the code produced the other one.
 */
export default clerkMiddleware(async (auth, request) => {
  if (!request.nextUrl.pathname.startsWith("/dashboard")) return;

  /*
   * `redirectToSignIn()` AND NOT `auth.protect()`. Measured: bare
   * `auth.protect()` here answered 404 for a signed-out visitor — it refuses
   * rather than redirects unless it is told where to send people, which is
   * right for an API and wrong for a page. A dashboard that reports itself
   * missing is a worse answer than the shell-and-meta-refresh it replaced.
   */
  const { userId, redirectToSignIn } = await auth();
  if (userId === null) return redirectToSignIn();
});

export const config = {
  matcher: [
    /*
     * Every API route. `POST /api/links` reads a session IF ONE EXISTS and is
     * open to strangers either way (§7: anonymous creation is the product), so
     * it needs the middleware to have run even though it demands nothing of
     * it. The authenticated writes live on the item path, which is what makes
     * that split work.
     */
    "/api/:path*",

    // The dashboard, which is the thing a session buys.
    "/dashboard/:path*",

    /*
     * THE HOMEPAGE, AND ONLY THE HOMEPAGE — `"/"`, not `"/:path*"`.
     *
     * Its header reads the session so a signed-in visitor is offered their
     * links rather than invited to sign in again. `auth()` needs no provider,
     * but it DOES need this middleware to have run on the route, which is the
     * distinction that made the first attempt at that header throw.
     *
     * The exact path matters: `/:path*` would pull in `/:slug`, which is the
     * entire reason this matcher is an allowlist. One route's session lookup
     * is a cost the landing page can carry; every recipient of every short
     * link paying for one is not.
     *
     * `/missing`, `/ended` and `/preview/:slug` render the same header and are
     * deliberately NOT here — the redirect fetches the first two over loopback
     * to serve its 404 and 410 bodies, so middleware on them would be back on
     * the hot path. The header degrades there instead; see `site-header.tsx`.
     */
    "/",

    // Clerk's own prebuilt screens.
    "/sign-in/:path*",
    "/sign-up/:path*",
  ],
};

import type { NextRequest } from "next/server";

import { ApiError } from "@/lib/api/types";

/**
 * Refuses a cross-origin write. ARCHITECTURE §7.
 *
 * §7 is explicit that this is this design's job and that it used to be free:
 * Next validates the origin of a Server Action call, but a hand-written route
 * handler gets no such check, and Clerk authenticates from a session cookie
 * the browser attaches to cross-origin requests. So without this, any page a
 * signed-in owner visits can delete their links.
 *
 * `POST /api/links` USES `isSameOrigin` RATHER THAN THE ASSERTION, and the
 * reason changed under it at step 7.
 *
 * §7 says a forged create "gains only what they could get by visiting the
 * homepage themselves" — true while every create was ownerless. Once the route
 * started stamping `clerk_user_id` from the session, a forged create wrote a
 * row into the VICTIM's account, with no expiry, visible in their dashboard.
 * Measured, and worse than it sounds: `content-type: text/plain` is a CORS
 * "simple" request, so it needs no preflight, and `request.json()` parses the
 * body regardless of what the header claims. 201, link created.
 *
 * Refusing it outright would break §7's other promise — anonymous creation is
 * the product, for any client including `curl`. So the route stays open and
 * only the OWNERSHIP is conditional: a cross-origin create makes an anonymous
 * link, which is exactly what it made before step 7, and a forgery gains
 * nothing again.
 *
 * `Sec-Fetch-Site` FIRST, BECAUSE THE BROWSER SETS IT AND SCRIPTS CANNOT.
 * `Origin` is also set by the browser but is absent on some same-origin
 * requests, so it is the fallback rather than the test. A request carrying
 * neither is refused: every browser that can run this app's JavaScript sends
 * `Sec-Fetch-Site`, so "neither header" means something that is not one of
 * them, and the safe answer to that on a destructive route is no.
 */
export const isSameOrigin = (request: NextRequest): boolean => {
  const site = request.headers.get("sec-fetch-site");

  if (site !== null) {
    // `same-origin` for fetch from our own page; `none` for a user typing the
    // URL or a script with no initiating site, which cannot be a forgery
    // because there is no victim's browser involved.
    return site === "same-origin" || site === "none";
  }

  // Older browsers send `Origin` and not `Sec-Fetch-Site`.
  const origin = request.headers.get("origin");
  return origin !== null && origin === request.nextUrl.origin;
};

export const assertSameOrigin = (request: NextRequest) => {
  if (!isSameOrigin(request)) throw refused();
};

const refused = () =>
  new ApiError(
    "cross-origin",
    "That request didn’t come from this site, so it wasn’t carried out.",
  );

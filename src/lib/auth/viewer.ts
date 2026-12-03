import { auth } from "@clerk/nextjs/server";

import { ApiError } from "@/lib/api/types";

/**
 * Who is calling. ARCHITECTURE §7.
 *
 * Clerk owns identity and §3 has no `users` table, so a viewer is a Clerk user
 * id and nothing else. Email and profile data stay in Clerk and are read from
 * the session, never copied into Postgres.
 *
 * `auth()` NEEDS THE MIDDLEWARE TO HAVE RUN for this request, which is why
 * `proxy.ts`'s matcher names every route that calls either of these. It is an
 * allowlist precisely so `/:slug` — which calls neither — pays nothing.
 */

/**
 * The signed-in user's id, or null.
 *
 * Null is an ordinary answer, not a failure: anonymous creation is the
 * product, so `POST /api/links` reads this and carries on either way.
 */
export const viewerId = async (): Promise<string | null> => {
  const { userId } = await auth();
  return userId;
};

/**
 * The signed-in user's id, or a 401.
 *
 * For the routes §7 marks "session": the dashboard's list, one link, and its
 * writes. 401 rather than §7's 404 rule, because that rule is about not
 * confirming whether an id exists — "you are not signed in" says nothing about
 * any resource, and the dashboard's response to it is to send you to sign in,
 * which it cannot do if the answer reads as a missing link.
 */
export const requireViewer = async (): Promise<string> => {
  const userId = await viewerId();
  if (userId === null) {
    throw new ApiError("unauthenticated", "Sign in to see your links.");
  }
  return userId;
};

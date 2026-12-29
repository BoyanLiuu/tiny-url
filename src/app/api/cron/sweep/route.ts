import { Redis } from "@upstash/redis";
import { NextResponse, type NextRequest } from "next/server";

import { errorResponse } from "@/lib/api/error-response";
import { ApiError } from "@/lib/api/types";
import { db } from "@/lib/db/client";
import { COUNTER_KEY } from "@/lib/links/counter";
import { sweepExpiredLinks } from "@/lib/links/sweep";

/**
 * `GET /api/cron/sweep` — the daily expiry sweep. §3, step 16.
 *
 * A BEARER TOKEN, NOT A SESSION. Vercel Cron calls this with no user and no
 * cookie, so Clerk has nothing to read — and §7's other routes all key off a
 * session. `CRON_SECRET` is what separates Vercel's scheduler from anyone who
 * reads the route list, and Vercel sends it as `Authorization: Bearer …` on
 * every cron invocation by convention.
 *
 * THE ROUTE REFUSES WHEN THE SECRET IS UNSET, which is the opposite of how
 * `IP_HASH_PEPPER` behaves two files over, and the asymmetry is the point. A
 * missing pepper costs one nullable column on a row; a missing cron secret
 * would leave an unauthenticated endpoint that DELETES DATA. The pepper fails
 * open because the redirect is the product; this fails closed because deletion
 * is not.
 *
 * IT IS NOT ON THE `proxy.ts` MATCHER's dashboard branch, so Clerk runs over
 * it (the matcher covers `/api/:path*`) without demanding anything — which is
 * correct: the middleware's only protected prefix is `/dashboard`, and this
 * route does its own authorization below.
 */

/**
 * Vercel's own header, and a constant-time-ish comparison is not worth it
 * here: the secret is high-entropy and the endpoint is rate-limited by being
 * called once a day, so a timing oracle on a 32-byte random value is not the
 * weak link. Said out loud because "compare secrets in constant time" is a
 * reasonable instinct to have about this line.
 */
const authorize = (request: NextRequest): void => {
  const expected = process.env.CRON_SECRET?.trim();

  if (!expected) {
    /*
     * FAIL CLOSED. An unset secret must not mean "let everyone in" on the one
     * route that deletes rows. 503 rather than 401, because the fault is this
     * deployment's and not the caller's — and a 401 would tell an unauthorized
     * caller that a correct token exists to be found.
     */
    throw new ApiError(
      "unavailable",
      "This job is not configured on this deployment.",
    );
  }

  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    throw new ApiError("unauthenticated", "Not for you.");
  }
};

/**
 * KEEP-ALIVE FOR THE FREE UPSTASH DATABASE. Upstash archives a free database
 * that sees no traffic, and a demo can go weeks without anyone creating a
 * link — the only path that otherwise touches Redis. This route is the one
 * request the project is guaranteed every day, so it sends Redis one read.
 *
 * A `GET`, never `INCR`: incrementing the counter would burn a short code.
 * Logged rather than thrown, because a Redis outage must not stop the sweep or
 * hide its count.
 */
const keepRedisActive = async (): Promise<void> => {
  try {
    await Redis.fromEnv().get(COUNTER_KEY);
  } catch (error) {
    console.error("[cron/sweep] Redis keep-alive failed", error);
  }
};

export const GET = async (request: NextRequest) => {
  try {
    authorize(request);

    const [result] = await Promise.all([
      sweepExpiredLinks(db),
      keepRedisActive(),
    ]);

    /*
     * LOGGED AS WELL AS RETURNED, because the response body is not where this
     * can be read. Vercel's cron and runtime logs record the invocation and
     * its status, NOT the body — so the previous version of this comment
     * claimed the logs distinguished a zero-delete run from a run that never
     * happened, while the only place the count existed was a response nobody
     * reads. A review caught the gap.
     *
     * It matters for this job specifically: deleting nothing is its correct
     * behaviour on most days, so "0" and "did not run" look identical unless
     * one of them says so.
     */
    console.log("[cron/sweep]", JSON.stringify(result));

    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, "GET /api/cron/sweep");
  }
};

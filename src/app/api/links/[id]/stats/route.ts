import { NextResponse, type NextRequest } from "next/server";

import { errorResponse } from "@/lib/api/error-response";
import { readId } from "@/lib/api/read-id";
import { ApiError } from "@/lib/api/types";
import { requireViewer } from "@/lib/auth/viewer";
import { db } from "@/lib/db/client";
import { getStats } from "@/lib/stats/queries";
import { parseRange } from "@/lib/stats/window";

/**
 * `GET /api/links/:id/stats?range=30d` — ARCHITECTURE §7, step 9.
 *
 * SESSION REQUIRED, and ownership filtered inside `getStats` rather than here:
 * §7 makes analytics owner-only, and it reaches the link through `getLink`, so
 * a link that is not yours answers 404 exactly as it does on every other read.
 * The aggregates never run for a link the caller cannot see.
 *
 * NO ORIGIN CHECK, matching the sibling `GET /api/links/:id`. A forged GET
 * leaks nothing to the forger — the response goes to the owner's own browser
 * and a cross-origin page cannot read it. The origin check belongs on the
 * writes, which is where it is.
 *
 * AN ENDPOINT RATHER THAN A SERVER COMPONENT READ, which §7's reversal entry
 * explains: the range selector refetches through TanStack Query instead of
 * navigating, because a range toggle is not a navigation and there is no
 * server render to hang it on. This endpoint is the reason the rest of the
 * dashboard became HTTP too.
 */

export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    const clerkUserId = await requireViewer();
    const { id } = await context.params;
    const range = parseRange(request.nextUrl.searchParams.get("range"));
    if (range === null) {
      throw new ApiError(
        "invalid-url",
        "That isn’t a range this page can show.",
      );
    }

    return NextResponse.json(
      await getStats(db, clerkUserId, readId(id), range),
    );
  } catch (error) {
    return errorResponse(error, "GET /api/links/:id/stats");
  }
};

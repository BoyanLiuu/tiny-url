import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { errorResponse } from "@/lib/api/error-response";
import { readId } from "@/lib/api/read-id";
import { assertSameOrigin } from "@/lib/api/same-origin";
import { ApiError, TITLE_MAX_LENGTH } from "@/lib/api/types";
import { requireViewer } from "@/lib/auth/viewer";
import { db } from "@/lib/db/client";
import { ownHost } from "@/lib/links/config";
import { deleteLink, getLink, updateLink } from "@/lib/links/queries";

/**
 * `/api/links/:id` — one link. ARCHITECTURE §7.
 *
 * SESSION REQUIRED ON ALL THREE, and ownership is filtered explicitly in
 * `queries.ts` rather than inferred from the id in this path. §7: proving who
 * is calling is not the same as proving they may act.
 *
 * A LINK THAT IS NOT YOURS ANSWERS 404, never 403. The two are the same
 * outcome deliberately — a 403 would confirm the id exists, which is all an
 * enumeration needs.
 *
 * THE WRITES CHECK THE ORIGIN AND THE READ DOES NOT. §7: Clerk authenticates
 * from a session cookie the browser attaches to cross-origin requests, so
 * without the check any page a signed-in owner visits could delete their
 * links. A forged GET leaks nothing to the forger — the response goes to the
 * owner's browser and the attacker's page cannot read it across origins.
 */

export const GET = async (
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    const clerkUserId = await requireViewer();
    const { id } = await context.params;
    return NextResponse.json(await getLink(db, clerkUserId, readId(id)));
  } catch (error) {
    return errorResponse(error, "GET /api/links/:id");
  }
};

/**
 * The body §7 documents: `{ destination?, isActive?, expiresAt? }`, plus the
 * title the edit screen sends.
 *
 * AN ABSENT KEY MEANS "LEAVE IT ALONE", which is not the same as clearing it —
 * so `nullish` where null is meaningful and `optional` where it is not.
 * `collectUpdateIssues` is what tells the two apart downstream.
 *
 * No `slug`: §7's `PATCH` cannot change the short address, because people
 * already hold it.
 */
const PatchBody = z.object({
  destinationUrl: z.string().max(2048).optional(),
  title: z
    .string()
    .max(TITLE_MAX_LENGTH * 4)
    .nullish(),
  isActive: z.boolean().optional(),
  expiresAt: z.string().max(64).nullish(),
});

export const PATCH = async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireViewer();
    const { id } = await context.params;

    const body: unknown = await request.json().catch(() => null);
    const parsed = PatchBody.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        "invalid-url",
        "That request didn’t look like a change to a link.",
      );
    }

    // §7: mutations return the updated resource, so the client can reconcile
    // its query cache without a second request.
    return NextResponse.json(
      await updateLink(db, clerkUserId, readId(id), parsed.data, ownHost()),
    );
  } catch (error) {
    return errorResponse(error, "PATCH /api/links/:id");
  }
};

export const DELETE = async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  try {
    assertSameOrigin(request);
    const clerkUserId = await requireViewer();
    const { id } = await context.params;

    await deleteLink(db, clerkUserId, readId(id));

    /*
     * 204 and no body. The row is gone, its clicks cascaded, and the slug is
     * claimable again — there is no updated resource to return, and §3 says a
     * deleted link reads as though it never existed.
     */
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error, "DELETE /api/links/:id");
  }
};

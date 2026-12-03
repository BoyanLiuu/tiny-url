import { NextResponse } from "next/server";

import { ApiError, isApiError } from "@/lib/api/types";
import { toWireError } from "@/lib/api/wire";

/**
 * One error answer for every route handler. ARCHITECTURE §7.
 *
 * NOTHING UNEXPECTED IS DESCRIBED TO THE CALLER. An `ApiError` was raised
 * deliberately and its message was written to be read by whoever asked; a
 * driver error or a stack trace was not, and putting one in a response body
 * tells a stranger about the inside of the service while giving them nothing
 * they could act on.
 *
 * `where` goes to the log rather than the response, so the line that explains
 * the 503 is findable without the 503 explaining itself.
 */
export const errorResponse = (error: unknown, where: string) => {
  if (isApiError(error)) {
    return NextResponse.json(toWireError(error), { status: error.status });
  }

  console.error(`${where} failed:`, error);

  return NextResponse.json(
    toWireError(
      new ApiError(
        "unavailable",
        "That didn’t go through. Try again in a minute.",
      ),
    ),
    { status: 503 },
  );
};

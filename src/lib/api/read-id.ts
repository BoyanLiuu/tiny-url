import { ApiError } from "@/lib/api/types";

/**
 * The `:id` path segment, for the routes keyed by one. ARCHITECTURE §7.
 *
 * SHARED BY `/api/links/:id` AND `/api/links/:id/stats`, which had a verbatim
 * copy each. Two copies of a guard is two places to fix it, and the thing it
 * guards against is subtle enough to be worth fixing once.
 *
 * A BAD ID IS A 404, NOT A 503. This was `z.string().parse(id)` on the first
 * route, which throws a `ZodError` — and `errorResponse` has no idea what that
 * is, so it logged a stack trace and answered 503 "try again in a minute" for
 * a path that will never work. An id that cannot be an id names no link, which
 * is the same answer as an id that names someone else's: §7's 404-not-403
 * rule, extended to ids that are not even well formed.
 *
 * The length ceiling is deliberately loose. It is not validating the uuid
 * shape — `getLink` will answer 404 for anything that does not exist anyway —
 * it is stopping a megabyte of path from reaching a query as a parameter.
 */
const MAX_ID_LENGTH = 64;

export const readId = (id: string): string => {
  if (id.length === 0 || id.length > MAX_ID_LENGTH) {
    throw new ApiError("not-found", "That link isn’t here any more.");
  }
  return id;
};

import {
  ApiError,
  type ApiErrorCode,
  type FieldIssue,
  type LinkField,
  ValidationError,
} from "@/lib/api/types";

/**
 * How an error crosses the wire. ARCHITECTURE §7.
 *
 * Until step 6 the client held real `ApiError` and `ValidationError` objects,
 * because the mock threw them in the same process. Over HTTP something has to
 * take them apart and put them back together, and this module is both halves
 * in one file ON PURPOSE: a serialiser and a parser that disagree is the
 * failure mode, and they are hardest to let drift when they are eight lines
 * apart.
 *
 * The shape is §7's requirement, not a convenience: *"A failed write answers
 * with every field that failed, not the first"*, and `issues` is what carries
 * that. Every screen built in step 2 reads `error.issues` and `error.code`
 * already, so rebuilding the same classes here is what keeps those screens
 * working untouched when the mock goes.
 */

export type WireError = {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Present only for a validation failure, and then never empty. */
    issues?: FieldIssue[];
  };
};

const FIELDS: readonly LinkField[] = ["url", "title", "slug", "expiresAt"];

/** Turns an error the service raised into the body a route answers with. */
export const toWireError = (error: ApiError): WireError => ({
  error: {
    code: error.code,
    message: error.message,
    ...(error instanceof ValidationError ? { issues: [...error.issues] } : {}),
  },
});

/**
 * Turns that body back into the error the screens already know how to show.
 *
 * READ DEFENSIVELY, because this parses a response. The server is ours today
 * and a proxy, a captive portal or a future version of it is not — so a body
 * that is not the documented shape becomes a plain `unavailable` rather than
 * an `undefined` reaching a component that will try to render it.
 */
export const fromWireError = (body: unknown, status: number): ApiError => {
  const wire =
    typeof body === "object" && body !== null && "error" in body
      ? (body as WireError).error
      : undefined;

  if (wire === undefined || typeof wire.code !== "string") {
    return new ApiError(
      "unavailable",
      `That didn’t go through (${status}). Try again in a minute.`,
    );
  }

  const issues = Array.isArray(wire.issues)
    ? wire.issues.filter(isFieldIssue)
    : [];

  /*
   * `ValidationError` refuses to be built empty, so a body claiming issues and
   * carrying none — or carrying only unrecognised ones — falls back to the
   * plain error rather than throwing inside the error path, which is the one
   * place a second failure has nowhere to go.
   */
  if (issues.length > 0) return new ValidationError(issues);

  return new ApiError(wire.code as ApiErrorCode, String(wire.message ?? ""));
};

const isFieldIssue = (value: unknown): value is FieldIssue =>
  typeof value === "object" &&
  value !== null &&
  "field" in value &&
  "code" in value &&
  "message" in value &&
  FIELDS.includes((value as FieldIssue).field) &&
  typeof (value as FieldIssue).code === "string" &&
  typeof (value as FieldIssue).message === "string";

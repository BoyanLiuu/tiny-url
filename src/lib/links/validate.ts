/**
 * Destination and alias rules, shared by the mock now and the create route at
 * step 6. ARCHITECTURE §7: a destination must parse as http(s), must not
 * resolve to a private address, and must not point back at this host.
 *
 * The private-address check here is lexical only. It rejects the literals and
 * ranges an attacker types directly; it cannot see where a hostname resolves.
 * The server-side check at step 6 is what closes that, and until then this is
 * a UX guard rather than an SSRF defence.
 */

import { ApiError, TITLE_MAX_LENGTH } from "@/lib/api/types";

/** Reserved first path segments. A link here would shadow a real route. */
export const RESERVED_SLUGS = new Set([
  "api",
  "dashboard",
  "login",
  "sign-in",
  "sign-up",
  "_next",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
]);

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /\.local$/i,
  /\.internal$/i,
];

/** ARCHITECTURE §4 specifies this exactly: `^[a-zA-Z0-9_-]{3,32}$`. */
const SLUG_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

export const assertValidDestination = (raw: string, ownHost: string): URL => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiError("invalid-url", "That is not a web address.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError("invalid-url", "Only http and https links work here.");
  }

  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(url.hostname))) {
    throw new ApiError(
      "private-address",
      "Private and local addresses can’t be shortened.",
    );
  }

  if (url.host.toLowerCase() === ownHost.toLowerCase()) {
    throw new ApiError(
      "self-reference",
      "That points back at this site, which would loop forever.",
    );
  }

  return url;
};

/**
 * Returns the title to store, or null when there is nothing to store.
 *
 * Trimming before measuring matters: a title of 30 spaces is not a title, and
 * one that only exceeds the cap because of trailing whitespace should be
 * accepted rather than refused on a character the user cannot see.
 */
export const normaliseTitle = (title: string | null | undefined) => {
  if (title === null || title === undefined) return null;

  const trimmed = title.trim();
  if (trimmed === "") return null;

  if (trimmed.length > TITLE_MAX_LENGTH) {
    throw new ApiError(
      "title-too-long",
      `A title can be up to ${TITLE_MAX_LENGTH} characters.`,
    );
  }

  return trimmed;
};

export const assertValidAlias = (alias: string) => {
  if (!SLUG_PATTERN.test(alias)) {
    throw new ApiError(
      "invalid-alias",
      "Use 3 to 32 letters, numbers, hyphens or underscores.",
    );
  }

  if (RESERVED_SLUGS.has(alias.toLowerCase())) {
    throw new ApiError(
      "alias-reserved",
      `“${alias}” is reserved. Pick another alias.`,
    );
  }
};

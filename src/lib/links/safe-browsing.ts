import type { FieldIssue } from "@/lib/api/types";

/**
 * Google Safe Browsing on create. ARCHITECTURE §8.
 *
 * §8 is clear about how little this buys and why it is still worth having: it
 * "catches known-bad URLs only, which is the recycled end of automated abuse
 * rather than fresh phishing". A destination registered an hour ago will pass.
 * What it stops is the bulk end, where the same URLs are reused until someone
 * reports them.
 *
 * IT FAILS OPEN, and §8 says so outright: "a slow Google must not stop link
 * creation". That is the opposite of `limits.ts`, which fails closed, and the
 * difference is what each failure costs. A rate limiter that cannot count has
 * no idea whether this is the first create of the minute or the five hundredth.
 * A Safe Browsing lookup that times out leaves a destination unjudged — and an
 * unjudged destination is overwhelmingly fine, while a creation path that
 * stops whenever Google is slow is broken for everyone including the honest.
 *
 * A MISSING KEY IS NOT THE SAME AS A SLOW GOOGLE, and it is treated
 * differently. A timeout is transient and invisible; an unset
 * `SAFE_BROWSING_KEY` means the check never runs at all, for every link, until
 * someone notices. That is worth saying out loud once per process rather than
 * silently passing every destination — so it warns and then allows, which
 * keeps §8's fail-open promise without pretending the layer is there.
 */

const ENDPOINT = "https://safebrowsing.googleapis.com/v4/threatMatches:find";

/**
 * §8's "fails open on timeout" needs a timeout to fail open ON. Without one,
 * a Google that accepts the connection and never answers holds the create
 * request open until the platform kills it — which is the outage the fail-open
 * rule exists to prevent, arriving by a different door.
 */
const TIMEOUT_MS = 2000;

const THREAT_TYPES = [
  "MALWARE",
  "SOCIAL_ENGINEERING",
  "UNWANTED_SOFTWARE",
  "POTENTIALLY_HARMFUL_APPLICATION",
];

export const UNSAFE_MESSAGE =
  "That destination is flagged as unsafe, so it can’t be shortened.";

const unsafeIssue = (): FieldIssue => ({
  field: "url",
  code: "unsafe-destination",
  message: UNSAFE_MESSAGE,
});

/** Warned once per process, not once per create. */
let warnedAboutMissingKey = false;

export type SafeBrowsing = {
  /** The issue to report, or null when there is nothing against this URL. */
  check: (url: string) => Promise<FieldIssue | null>;
};

/**
 * Always allows. For tests and for any caller that has no key.
 *
 * Named rather than achieved by passing `undefined`, so a test that means "no
 * checking" says so, and a missing key in production is never mistaken for a
 * deliberate choice.
 */
export const allowAllDestinations = (): SafeBrowsing => ({
  check: async () => null,
});

export const googleSafeBrowsing = (
  options: {
    key?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    onError?: (error: unknown) => void;
  } = {},
): SafeBrowsing => {
  const key = options.key ?? process.env.SAFE_BROWSING_KEY;
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

  return {
    check: async (url) => {
      if (!key) {
        if (!warnedAboutMissingKey) {
          warnedAboutMissingKey = true;
          console.warn(
            "SAFE_BROWSING_KEY is not set, so no destination is being checked " +
              "against Google Safe Browsing. §8 counts this as one of four " +
              "abuse layers; the other three are still in place.",
          );
        }
        return null;
      }

      /*
       * `AbortSignal.timeout` rather than a race against a sleeping promise:
       * it cancels the request itself, so a slow Google stops costing us a
       * socket the moment we stop waiting for it.
       */
      try {
        const response = await doFetch(`${ENDPOINT}?key=${key}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
          body: JSON.stringify({
            client: { clientId: "tiny-url", clientVersion: "1.0.0" },
            threatInfo: {
              threatTypes: THREAT_TYPES,
              platformTypes: ["ANY_PLATFORM"],
              threatEntryTypes: ["URL"],
              threatEntries: [{ url }],
            },
          }),
        });

        if (!response.ok) {
          /*
           * A 4xx here is usually our own fault — a key that is unset, wrong,
           * or past its quota — and it is exactly the case that must not be
           * read as "this URL is fine". It is reported and then allowed, which
           * is fail-open with a trail rather than fail-open in silence.
           */
          options.onError?.(
            new Error(`Safe Browsing answered ${response.status}`),
          );
          return null;
        }

        const body: unknown = await response.json();

        /*
         * The API answers `{}` for a URL it has nothing against, and
         * `{ matches: [...] }` when it does. Read defensively rather than
         * cast: this is a third party's shape, and the consequence of reading
         * it wrong in the permissive direction is shortening a malware link.
         */
        const matches =
          typeof body === "object" && body !== null && "matches" in body
            ? (body as { matches?: unknown }).matches
            : undefined;

        if (Array.isArray(matches) && matches.length > 0) {
          return unsafeIssue();
        }

        return null;
      } catch (error) {
        // §8: fails open on timeout or error. The reason still goes somewhere.
        options.onError?.(error);
        return null;
      }
    },
  };
};

/** Resets the once-per-process warning. For tests only. */
export const resetSafeBrowsingWarning = () => {
  warnedAboutMissingKey = false;
};

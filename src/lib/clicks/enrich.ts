import { createHash } from "node:crypto";

/**
 * What a click row carries beyond its link and its timestamp.
 * ARCHITECTURE §3, §5, and IMPLEMENTATION_PLAN step 8.
 *
 * HEADERS ONLY. No outbound lookup, nothing a visitor waits on, nothing that
 * can be slow. Every value here is read off the request that is already in
 * memory, which is what makes the whole module synchronous and pure apart from
 * one hash.
 *
 * NOTHING IN HERE MAY THROW, and that is the load-bearing property rather than
 * a nicety. `recordClick` runs inside the redirect's `after()` callback, whose
 * `catch` is deliberately silent — so an exception raised while parsing a
 * header does not lose the HEADER, it loses the whole click row. A malformed
 * `referer` must cost its own field and nothing else. Every parse below is
 * therefore independently fallible, and `enrichClick` is tested against
 * deliberate garbage in every field at once.
 *
 * NULL IS AN ORDINARY VALUE, not a failure. A direct visit has no `referer`; a
 * request outside Vercel has no country; a client can send no `user-agent` at
 * all. §3 makes all six columns nullable for exactly this reason, and the
 * stats queries `coalesce` rather than filter.
 */
export type ClickEnrichment = {
  country: string | null;
  referrerHost: string | null;
  deviceType: DeviceType | null;
  os: string | null;
  browser: string | null;
  ipHash: string | null;
};

export type DeviceType = "mobile" | "tablet" | "desktop";

/**
 * `x-vercel-ip-country`, the one piece of this that cannot be produced outside
 * Vercel. §1 lists it as one of exactly three places Vercel appears in the
 * code.
 *
 * VALIDATED, NOT TRUSTED, because the column is `VarChar(2)`. A longer value
 * would make the INSERT throw, and an INSERT that throws here is a lost click
 * row — the one failure this module exists to avoid. Two ASCII letters or
 * null.
 */
export const readCountry = (raw: string | null): string | null => {
  if (raw === null) return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
};

/**
 * The referring page's host, or null for a visit with no referring page.
 *
 * EXPECT NULL FOR MOST CLICKS, and this is the number that will look broken
 * first. A `referer` arrives only when a WEB PAGE sent the visitor; short
 * links get opened from messaging apps, email clients, QR scans and pasted
 * addresses, none of which send one. §3's query reads `coalesce(referrer_host,
 * 'direct')`, so those land in one honest bucket rather than being dropped.
 *
 * `www.` IS STRIPPED and the host is lowercased, so `www.google.com` and
 * `google.com` are one row in the breakdown instead of two that have to be
 * added up by eye. That is a deliberate loss of information: a site serving
 * different content on the bare domain and on `www` becomes indistinguishable
 * here, which no site does on purpose.
 *
 * The port is dropped with it — `URL.hostname`, not `URL.host`. A breakdown
 * that separates `localhost:3101` from `localhost:3000` would only ever split
 * development traffic.
 */
/** The longest a DNS name can be, so nothing real exceeds it. */
const MAX_HOST_LENGTH = 253;

export const readReferrerHost = (raw: string | null): string | null => {
  if (raw === null) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    /*
     * Not an error worth recording. The `referer` header is set by the
     * visitor's browser and can be anything at all — `about:blank` parses,
     * a truncated address does not, and neither is something this product can
     * act on.
     */
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "") return null;

  /*
   * BOUNDED, which the first version of this was not. `referer` is a request
   * header, so the host inside it is whatever the client says — a review
   * confirmed a 5 012-character `referrer_host` reaching the column. The
   * column is `text`, so nothing throws; it simply stores five kilobytes per
   * click on the one table expected to grow, and feeds it to the `GROUP BY`
   * behind the referrers breakdown.
   *
   * 253 is the longest a DNS name can be, so nothing real is lost — and null
   * rather than truncation, because the first 253 characters of a fake host
   * are also a fake host, and truncating would silently merge distinct ones.
   */
  if (host.length > MAX_HOST_LENGTH) return null;

  return host.startsWith("www.") ? host.slice(4) : host;
};

/*
 * THE USER-AGENT PARSE IS HAND-WRITTEN, AND NARROW ON PURPOSE.
 *
 * Two reasons, and the second is the one that decided it:
 *
 *   1. `ua-parser-js` and its peers return a dozen fields of which this
 *      schema stores three, and they claim a precision the input no longer
 *      supports (below). A library here would be a dependency on the hot
 *      path's own module graph in exchange for detail §3 has no column for.
 *   2. `ua-parser-js` was compromised at the registry in 2021 and shipped a
 *      cryptominer and a credential stealer to everything that installed it
 *      for several hours. This parse reads a header an attacker controls, in
 *      a process holding a database URL and `IP_HASH_PEPPER`. Sixty lines of
 *      regex that any reviewer can read through is the cheaper risk.
 *
 * WHAT THIS CANNOT KNOW, so the analytics page does not imply it can:
 *
 *   - Browser VERSIONS. Chrome froze its major version at 131 in the UA
 *     string and reports the real one only through client hints that must be
 *     requested. No column stores a version, so nothing is lost.
 *   - Device MODELS. Chrome on Android reports a generic `K` in place of the
 *     model. `device_type` is a bucket, never a model, for that reason.
 *   - Anything about a client that sends no `user-agent`, which is most
 *     scripts and some privacy tools. All three fields go null together and
 *     the row still lands.
 *
 * Unknown is NULL, never `"Other"`. A null says "we could not tell"; an
 * `Other` bucket in a breakdown table reads as a real thing visitors chose.
 */

/** Ordered, because every one of these lies about being the ones below it. */
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  // `Edg` must precede Chrome: Edge's UA contains `Chrome/` verbatim.
  [/\bEdg(?:iOS|A|)\//, "Edge"],
  // Opera, likewise, and `OPR` is the only token that identifies it.
  [/\bOPR\//, "Opera"],
  [/\bOpera\//, "Opera"],
  // Samsung Internet carries both `Chrome/` and `SamsungBrowser/`.
  [/\bSamsungBrowser\//, "Samsung Internet"],
  // Firefox on iOS is `FxiOS`, which does NOT contain `Firefox`.
  [/\bFxiOS\//, "Firefox"],
  [/\bFirefox\//, "Firefox"],
  // Chrome on iOS is `CriOS`, and has no `Chrome/` token.
  [/\bCriOS\//, "Chrome"],
  [/\bChrome\//, "Chrome"],
  // Last, because every browser above also claims `Safari/`.
  [/\bSafari\//, "Safari"],
];

const OSES: ReadonlyArray<readonly [RegExp, string]> = [
  // Before the Linux check: Android's UA says `Linux` too.
  [/\bAndroid\b/, "Android"],
  [/\b(?:iPhone|iPad|iPod)\b/, "iOS"],
  [/\bWindows NT\b/, "Windows"],
  // Before the macOS check, which `CrOS` strings do not match but ordering
  // here is cheaper than reasoning about it later.
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b/, "macOS"],
  [/\bLinux\b/, "Linux"],
];

const firstMatch = (
  ua: string,
  table: ReadonlyArray<readonly [RegExp, string]>,
): string | null => {
  for (const [pattern, name] of table) {
    if (pattern.test(ua)) return name;
  }
  return null;
};

/** The four platforms that imply a desktop once no form factor was named. */
const DESKTOP_OSES: ReadonlySet<string> = new Set([
  "Windows",
  "macOS",
  "Linux",
  "ChromeOS",
]);

/**
 * `mobile`, `tablet` or `desktop` from the UA string — or NULL, which is the
 * answer for most of the traffic nobody designed a UA string for.
 *
 * The tablet tests come first and they are the fiddly part. An Android tablet
 * is identified by the ABSENCE of `Mobile` in an `Android` UA — Android phones
 * include it and tablets do not — which is the one rule here that is a
 * convention rather than a token.
 *
 * DESKTOP REQUIRES A RECOGNISED DESKTOP OS, which is the rule a review
 * corrected. This returned `"desktop"` for any non-empty UA, so every link
 * previewer — `Slackbot-LinkExpanding`, WhatsApp, Googlebot, a bare `curl` —
 * was recorded as a desktop VISITOR with a null browser and a null OS. That
 * silently made desktop the product's largest bucket and filled it with
 * machines, which is worse than an honest gap: a null reads as "we could not
 * tell", and `desktop` reads as a person at a computer.
 *
 * It matters more here than it would elsewhere, because this project decided
 * against a bot column. Nulls are therefore the only signal that a click was
 * not a person, and overwriting them with a guess removes it.
 */
const deviceFromUserAgent = (
  ua: string,
  os: string | null,
): DeviceType | null => {
  if (ua === "") return null;

  if (/\biPad\b/.test(ua)) return "tablet";
  if (/\bTablet\b/.test(ua)) return "tablet";
  if (/\bAndroid\b/.test(ua) && !/\bMobile\b/.test(ua)) return "tablet";

  if (/\b(?:iPhone|iPod)\b/.test(ua)) return "mobile";
  if (/\bMobile\b/.test(ua)) return "mobile";
  if (/\bAndroid\b/.test(ua)) return "mobile";

  return os !== null && DESKTOP_OSES.has(os) ? "desktop" : null;
};

/** Long enough for any real platform name; `Windows` is 7. */
const MAX_OS_LENGTH = 32;

/**
 * `sec-ch-ua-platform`, which is a quoted string: `"macOS"`, `"Android"`.
 *
 * Preferred over the UA string when it is there, because it is a field rather
 * than a sentence — no ordering, no token that lies about another. It is only
 * there for Chromium over HTTPS, so the UA parse is not optional.
 *
 * BOUNDED AND CHARACTER-CHECKED, unlike the first version of this — which is
 * the same mistake `readCountry` was written to avoid and then did not get
 * applied here. The hint is a request header, so its value is whatever the
 * client says: a review confirmed a 5 000-character `os` reaching the column.
 * `os` is `text` in Postgres so nothing throws; it just stores five kilobytes
 * of someone's choosing, per click, on the one table expected to grow, and
 * puts it in a `GROUP BY` that the analytics page renders.
 *
 * Anything unexpected is null rather than truncated. A 5 000-character
 * platform is not a platform whose first 32 characters are worth keeping.
 *
 * Both `Chrome OS` and `Chromium OS` — the two spellings UA-CH actually
 * specifies — are folded to the one the UA table produces, or the bucket this
 * exists to merge would still be split in two.
 */
const platformFromHint = (hint: string | null): string | null => {
  if (hint === null) return null;
  const value = hint.trim().replace(/^"|"$/g, "").trim();

  if (value === "") return null;
  if (value === "Unknown") return null;
  if (
    value === "Chrome OS" ||
    value === "Chromium OS" ||
    value === "ChromeOS"
  ) {
    return "ChromeOS";
  }

  // Letters, digits, spaces, dots and dashes. Every platform UA-CH defines
  // fits, and nothing that does not fit is a platform.
  if (value.length > MAX_OS_LENGTH) return null;
  return /^[A-Za-z0-9 .-]+$/.test(value) ? value : null;
};

/**
 * Device, OS and browser, from the client hints when they are sent and the UA
 * string when they are not.
 *
 * WHY BOTH, rather than picking one: `sec-ch-ua-mobile` and
 * `sec-ch-ua-platform` are low-entropy hints sent by DEFAULT over HTTPS, which
 * makes them more reliable than regexing a sentence — and only Chromium sends
 * them. Safari and Firefox send neither, so UA-only would be wrong for
 * Chromium and hints-only would be blank for everyone else. Each field takes
 * the better source available for it.
 *
 * `sec-ch-ua-mobile` IS NOT CONSULTED FOR TABLETS, which is the subtle part.
 * Chrome on an Android tablet sends `?0` — the hint answers "is this a phone",
 * not "what shape is this" — so a tablet asserting `?0` would be filed as a
 * desktop. The UA check runs first and the hint only breaks the
 * mobile/desktop tie.
 */
export const parseClientHeaders = (headers: {
  userAgent: string | null;
  mobileHint: string | null;
  platformHint: string | null;
}): Pick<ClickEnrichment, "deviceType" | "os" | "browser"> => {
  const ua = headers.userAgent?.trim() ?? "";
  const os = platformFromHint(headers.platformHint) ?? firstMatch(ua, OSES);

  const fromUa = deviceFromUserAgent(ua, os);
  const mobileHint = headers.mobileHint?.trim();

  let deviceType = fromUa;
  if (fromUa !== "tablet" && mobileHint !== undefined && mobileHint !== "") {
    /*
     * An explicit hint outranks the UA's silence — a client sending
     * `sec-ch-ua-mobile` is a browser, which is exactly what the null above
     * is uncertain about. It still cannot overrule a tablet; see below.
     */
    if (mobileHint === "?1") deviceType = "mobile";
    else if (mobileHint === "?0") deviceType = "desktop";
  }

  return {
    deviceType,
    os,
    browser: ua === "" ? null : firstMatch(ua, BROWSERS),
  };
};

/**
 * The visitor's address, from the proxy headers. Never stored — the only thing
 * this is for is the hash below.
 *
 * `x-forwarded-for` IS A LIST and the client's own address is the FIRST entry;
 * every proxy appends its own. Taking the last would record the address of
 * Vercel's edge for every visitor on earth, which is one `ip_hash` for the
 * whole world.
 *
 * The list is also client-settable: anyone can send an `x-forwarded-for` and
 * our proxy appends rather than replaces. That is acceptable HERE and would
 * not be for rate limiting — a forged first entry costs one wrong unique
 * count, where §8's limiter keying off it would hand an attacker unlimited
 * creates. §8's limiter uses the platform's own resolved address for that
 * reason; this does not need to.
 */
export const readClientIp = (headers: {
  forwardedFor: string | null;
  realIp: string | null;
}): string | null => {
  const first = headers.forwardedFor?.split(",")[0]?.trim();
  if (first !== undefined && first !== "") return first;

  const real = headers.realIp?.trim();
  return real !== undefined && real !== "" ? real : null;
};

/** How much of the digest is kept. 128 bits — see `hashIp`. */
const IP_HASH_LENGTH = 32;

/**
 * `sha256(ip + pepper)`, truncated. §3: raw IPs are never stored.
 *
 * THE PEPPER IS WHAT MAKES THIS PRIVATE, not the hash. IPv4 has about four
 * billion addresses, so an unsalted `sha256(ip)` is enumerable in minutes and
 * is equivalent to storing the address outright. §3 is explicit that the value
 * is a permanent PSEUDONYM rather than anonymous: a leaked pepper and a leaked
 * table together are reversible, either alone is useless.
 *
 * TRUNCATED TO 128 BITS, which is far more than the job needs and is chosen
 * for the direction of the error. The hash feeds `count(DISTINCT ip_hash)`, so
 * a collision merges two visitors into one and UNDERCOUNTS uniques silently.
 * At 128 bits that is not reachable at any traffic this project will see; a
 * shorter hash would save bytes on the one table expected to grow, and buy a
 * number that is quietly wrong.
 *
 * NO PEPPER MEANS NULL, not an exception and not an unpeppered hash. Falling
 * back to a bare `sha256(ip)` would write a reversible column while every
 * comment here says otherwise, which is worse than writing nothing.
 */
export const hashIp = (ip: string, pepper: string | null): string | null => {
  if (pepper === null || pepper === "") return null;
  return createHash("sha256")
    .update(`${ip}${pepper}`)
    .digest("hex")
    .slice(0, IP_HASH_LENGTH);
};

/**
 * Everything §3's click row carries, read off one request.
 *
 * Takes a `Headers` rather than a `NextRequest`, so every test is a header map
 * and nothing has to build a request object to ask what a UA string parses to.
 */
export const enrichClick = (
  headers: Headers,
  pepper: string | null,
): ClickEnrichment => {
  const ip = readClientIp({
    forwardedFor: headers.get("x-forwarded-for"),
    realIp: headers.get("x-real-ip"),
  });

  return {
    country: readCountry(headers.get("x-vercel-ip-country")),
    referrerHost: readReferrerHost(headers.get("referer")),
    ...parseClientHeaders({
      userAgent: headers.get("user-agent"),
      mobileHint: headers.get("sec-ch-ua-mobile"),
      platformHint: headers.get("sec-ch-ua-platform"),
    }),
    ipHash: ip === null ? null : hashIp(ip, pepper),
  };
};

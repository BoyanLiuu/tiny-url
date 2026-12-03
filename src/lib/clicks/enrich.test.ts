import { describe, expect, it } from "vitest";

import {
  enrichClick,
  hashIp,
  parseClientHeaders,
  readClientIp,
  readCountry,
  readReferrerHost,
} from "@/lib/clicks/enrich";

/**
 * Step 8's enrichment. ARCHITECTURE §3, §5.
 *
 * Every test here is a header map in and six values out, because that is all
 * the module is. The two properties worth the file are at the bottom: nothing
 * throws, and a missing pepper does not cost the other five columns.
 */

const PEPPER = "a".repeat(32);

/** Real strings, copied from real browsers rather than invented. */
const UA = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
  safariIpad:
    "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
  chromeAndroidPhone:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  chromeAndroidTablet:
    "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  firefoxLinux:
    "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0",
  chromeIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1",
  firefoxIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/131.0 Mobile/15E148 Safari/605.1.15",
  operaWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  chromeBook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  curl: "curl/8.7.1",
  /*
   * The link previewers. Every one of these fetches a short URL when someone
   * pastes it into a chat, and every one was being recorded as a desktop
   * visitor before a review caught it.
   */
  slackbot:
    "Mozilla/5.0 (compatible; Slackbot-LinkExpanding 1.0; +https://api.slack.com/robots)",
  googlebot:
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  whatsapp: "WhatsApp/2.23.20.0 A",
} as const;

const parse = (userAgent: string) =>
  parseClientHeaders({ userAgent, mobileHint: null, platformHint: null });

describe("the user-agent parse", () => {
  /*
   * ORDERING IS THE WHOLE RISK IN THIS TABLE. Every browser below claims to be
   * one of the others: Edge and Opera and Samsung all carry `Chrome/`, Chrome
   * and all of them carry `Safari/`, and the iOS builds carry neither of their
   * own desktop names. A table that only held Chrome-on-Mac and
   * Safari-on-iPhone would pass against a parser that returns "Safari" for
   * everything with a `Safari/` token, which is the first thing anyone writes.
   */
  it.each([
    [UA.chromeMac, "Chrome", "macOS", "desktop"],
    [UA.safariMac, "Safari", "macOS", "desktop"],
    [UA.safariIphone, "Safari", "iOS", "mobile"],
    [UA.safariIpad, "Safari", "iOS", "tablet"],
    [UA.chromeAndroidPhone, "Chrome", "Android", "mobile"],
    [UA.chromeAndroidTablet, "Chrome", "Android", "tablet"],
    [UA.edgeWindows, "Edge", "Windows", "desktop"],
    [UA.firefoxLinux, "Firefox", "Linux", "desktop"],
    [UA.chromeIos, "Chrome", "iOS", "mobile"],
    [UA.firefoxIos, "Firefox", "iOS", "mobile"],
    [UA.operaWindows, "Opera", "Windows", "desktop"],
    [UA.samsungAndroid, "Samsung Internet", "Android", "mobile"],
    [UA.chromeBook, "Chrome", "ChromeOS", "desktop"],
  ])("reads %s", (ua, browser, os, deviceType) => {
    expect(parse(ua)).toEqual({ browser, os, deviceType });
  });

  it("files an Android tablet by the ABSENCE of `Mobile`", () => {
    /*
     * The one rule in the parse that is a convention rather than a token, and
     * the one most likely to be "simplified" away by someone reading the
     * regexes later: Android phones include `Mobile`, Android tablets do not.
     * Both strings below are otherwise near-identical.
     */
    expect(parse(UA.chromeAndroidPhone).deviceType).toBe("mobile");
    expect(parse(UA.chromeAndroidTablet).deviceType).toBe("tablet");
  });

  it("does NOT call a machine a desktop", () => {
    /*
     * The assertion this test had backwards. Its comment said calling `curl` a
     * desktop "would put every script in the product's largest bucket" — and
     * then asserted `deviceType: "desktop"`, pinning the thing the comment
     * objected to. A review caught the contradiction.
     *
     * `desktop` now requires a RECOGNISED desktop OS. None of these name one,
     * so all of them are null — which matters especially here, because this
     * project decided against a bot column: nulls are the only remaining
     * signal that a click was not a person.
     */
    for (const ua of [UA.curl, UA.slackbot, UA.googlebot, UA.whatsapp]) {
      expect(parse(ua).deviceType).toBe(null);
    }

    // And no `user-agent` at all is three nulls, not three guesses.
    expect(
      parseClientHeaders({
        userAgent: null,
        mobileHint: null,
        platformHint: null,
      }),
    ).toEqual({ browser: null, os: null, deviceType: null });
  });

  it("still calls a real desktop a desktop", () => {
    // The other half: the new rule must not turn every desktop into a null.
    // Each of these names one of the four platforms that implies one.
    expect(parse(UA.chromeMac).deviceType).toBe("desktop");
    expect(parse(UA.edgeWindows).deviceType).toBe("desktop");
    expect(parse(UA.firefoxLinux).deviceType).toBe("desktop");
    expect(parse(UA.chromeBook).deviceType).toBe("desktop");
  });

  it("says null rather than `Other` for a browser it cannot place", () => {
    // A null reads as "we could not tell". An `Other` row in a breakdown table
    // reads as a thing visitors chose.
    expect(parse("Mozilla/5.0 (compatible; SomeNewThing/1.0)").browser).toBe(
      null,
    );
  });
});

describe("the client hints", () => {
  it("prefers the platform hint over the UA string", () => {
    // A field beats a sentence: no ordering, no token that lies about another.
    expect(
      parseClientHeaders({
        userAgent: UA.chromeMac,
        mobileHint: "?0",
        platformHint: '"Windows"',
      }).os,
    ).toBe("Windows");
  });

  it("normalises `Chrome OS` to the spelling the UA table produces", () => {
    // Two spellings of one platform would be two rows in the breakdown.
    expect(
      parseClientHeaders({
        userAgent: UA.chromeBook,
        mobileHint: null,
        platformHint: '"Chrome OS"',
      }).os,
    ).toBe("ChromeOS");
  });

  it("ignores a platform hint of `Unknown`", () => {
    expect(
      parseClientHeaders({
        userAgent: UA.chromeMac,
        mobileHint: null,
        platformHint: '"Unknown"',
      }).os,
    ).toBe("macOS");
  });

  it("breaks the mobile/desktop tie with `sec-ch-ua-mobile`", () => {
    expect(
      parseClientHeaders({
        userAgent: UA.curl,
        mobileHint: "?1",
        platformHint: null,
      }).deviceType,
    ).toBe("mobile");
  });

  it("does NOT let `?0` overrule a tablet", () => {
    /*
     * The subtle one, and the reason the hint is consulted second. Chrome on an
     * Android tablet sends `sec-ch-ua-mobile: ?0` — the hint answers "is this
     * a phone", not "what shape is this". Trusting it here would file every
     * tablet as a desktop, and the UA string is the only source that knows
     * better.
     */
    expect(
      parseClientHeaders({
        userAgent: UA.chromeAndroidTablet,
        mobileHint: "?0",
        platformHint: '"Android"',
      }).deviceType,
    ).toBe("tablet");

    expect(
      parseClientHeaders({
        userAgent: UA.safariIpad,
        mobileHint: "?0",
        platformHint: null,
      }).deviceType,
    ).toBe("tablet");
  });
});

describe("the two fields a client can write freely", () => {
  /*
   * `country` was validated from the start and these two were not, which is
   * the gap a review found: both are request headers, so their contents are
   * whatever the client sends. The columns are `text` in Postgres, so nothing
   * throws — it simply stores kilobytes per click on the one table expected to
   * grow, and feeds them to the `GROUP BY` behind the breakdown tables.
   */
  it("refuses a host longer than DNS allows", () => {
    const absurd = `https://${"a".repeat(5000)}.example/`;
    expect(readReferrerHost(absurd)).toBe(null);

    // 253 is the limit, and a real host is nowhere near it.
    const longest = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.example`;
    expect(longest.length).toBeLessThanOrEqual(253);
    expect(readReferrerHost(`https://${longest}/`)).toBe(longest);
  });

  it("refuses a platform hint that is too long or not a platform", () => {
    const long = `"${"A".repeat(5000)}"`;
    expect(
      parseClientHeaders({
        userAgent: "",
        mobileHint: null,
        platformHint: long,
      }).os,
    ).toBe(null);

    // Not truncated to 32 characters: the first 32 of a fabricated platform
    // are also fabricated, and truncating would merge distinct fakes.
    expect(
      parseClientHeaders({
        userAgent: "",
        mobileHint: null,
        platformHint: '"<script>alert(1)</script>"',
      }).os,
    ).toBe(null);
  });

  it("keeps a real platform hint", () => {
    for (const platform of ["Windows", "macOS", "Android", "iOS", "Linux"]) {
      expect(
        parseClientHeaders({
          userAgent: "",
          mobileHint: null,
          platformHint: `"${platform}"`,
        }).os,
      ).toBe(platform);
    }
  });

  it("folds both spellings UA-CH defines for ChromeOS", () => {
    // `Chrome OS` and `Chromium OS` are both in the spec. Two spellings would
    // be two rows in a breakdown that exists to show one platform.
    for (const spelling of ["Chrome OS", "Chromium OS", "ChromeOS"]) {
      expect(
        parseClientHeaders({
          userAgent: "",
          mobileHint: null,
          platformHint: `"${spelling}"`,
        }).os,
      ).toBe("ChromeOS");
    }
  });
});

describe("the referrer host", () => {
  it("keeps the host and drops everything else", () => {
    expect(readReferrerHost("https://news.ycombinator.com/item?id=1#x")).toBe(
      "news.ycombinator.com",
    );
  });

  it("folds `www.` in, so one site is one row", () => {
    expect(readReferrerHost("https://www.google.com/search?q=a")).toBe(
      "google.com",
    );
    expect(readReferrerHost("https://google.com/")).toBe("google.com");
  });

  it("does not strip a host that merely begins with `www`", () => {
    // `wwwfoo.example` is not `foo.example`, and a `startsWith("www")` without
    // the dot would say it was.
    expect(readReferrerHost("https://wwwfoo.example/")).toBe("wwwfoo.example");
  });

  it("lowercases, because a host is case-insensitive and a GROUP BY is not", () => {
    expect(readReferrerHost("https://News.YCombinator.com/")).toBe(
      "news.ycombinator.com",
    );
  });

  it("drops the port", () => {
    expect(readReferrerHost("http://localhost:3101/dashboard")).toBe(
      "localhost",
    );
  });

  it("answers null for no referrer, which is most clicks", () => {
    // A short link opened from a messaging app, an email client, a QR scan or
    // a pasted address sends no `referer` at all. §3 coalesces these to
    // 'direct' rather than dropping them.
    expect(readReferrerHost(null)).toBe(null);
  });

  it("answers null for a referrer it cannot parse", () => {
    // The header is set by the visitor's browser and can be anything.
    expect(readReferrerHost("not a url")).toBe(null);
    expect(readReferrerHost("")).toBe(null);
    expect(readReferrerHost("about:blank")).toBe(null);
  });
});

describe("the country", () => {
  it("takes two letters, uppercased", () => {
    expect(readCountry("gb")).toBe("GB");
    expect(readCountry(" US ")).toBe("US");
  });

  it("refuses anything the VarChar(2) column could not hold", () => {
    /*
     * This is the guard that keeps a bad header from losing a whole click row:
     * a 3-character country would make the INSERT throw, inside the silent
     * `catch`, and the row would vanish along with its five good columns.
     */
    expect(readCountry("USA")).toBe(null);
    expect(readCountry("1")).toBe(null);
    expect(readCountry("")).toBe(null);
    expect(readCountry(null)).toBe(null);
  });
});

describe("the client address", () => {
  it("takes the FIRST entry of x-forwarded-for", () => {
    /*
     * Every proxy appends its own address, so the client is first and the last
     * entry is our own edge. Taking the last would record one `ip_hash` for
     * the entire world — a unique count of 1, forever, which no test of a
     * single request would reveal.
     */
    expect(
      readClientIp({
        forwardedFor: "203.0.113.7, 198.51.100.1, 198.51.100.2",
        realIp: null,
      }),
    ).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip", () => {
    expect(readClientIp({ forwardedFor: null, realIp: "203.0.113.7" })).toBe(
      "203.0.113.7",
    );
  });

  it("answers null when neither header is usable", () => {
    expect(readClientIp({ forwardedFor: null, realIp: null })).toBe(null);
    expect(readClientIp({ forwardedFor: "", realIp: "" })).toBe(null);
    expect(readClientIp({ forwardedFor: " , ", realIp: null })).toBe(null);
  });
});

describe("the ip hash", () => {
  it("is stable for one address, so a returning visitor is one visitor", () => {
    // The property `count(DISTINCT ip_hash)` depends on, and the reason §3
    // forbids rotating the pepper once there is data.
    expect(hashIp("203.0.113.7", PEPPER)).toBe(hashIp("203.0.113.7", PEPPER));
  });

  it("differs between addresses", () => {
    expect(hashIp("203.0.113.7", PEPPER)).not.toBe(
      hashIp("203.0.113.8", PEPPER),
    );
  });

  it("depends on the pepper, which is what makes it private", () => {
    // Without this the value is `sha256(ip)` over a 4-billion keyspace, which
    // is enumerable in minutes and equivalent to storing the address.
    expect(hashIp("203.0.113.7", PEPPER)).not.toBe(
      hashIp("203.0.113.7", "b".repeat(32)),
    );
  });

  it("stores no part of the address", () => {
    const hash = hashIp("203.0.113.7", PEPPER) ?? "";
    expect(hash).not.toContain("203");
    expect(hash).toMatch(/^[0-9a-f]{32}$/);
  });

  it("writes nothing rather than an unpeppered hash", () => {
    // A bare `sha256(ip)` fallback would write a reversible column under every
    // comment promising it was not.
    expect(hashIp("203.0.113.7", null)).toBe(null);
    expect(hashIp("203.0.113.7", "")).toBe(null);
  });
});

describe("enrichClick", () => {
  const headers = (entries: Record<string, string>) => new Headers(entries);

  it("reads a whole realistic request", () => {
    expect(
      enrichClick(
        headers({
          "x-vercel-ip-country": "GB",
          referer: "https://www.google.com/search?q=x",
          "user-agent": UA.safariIphone,
          "x-forwarded-for": "203.0.113.7, 198.51.100.1",
        }),
        PEPPER,
      ),
    ).toEqual({
      country: "GB",
      referrerHost: "google.com",
      deviceType: "mobile",
      os: "iOS",
      browser: "Safari",
      ipHash: hashIp("203.0.113.7", PEPPER),
    });
  });

  it("answers six nulls for a request carrying nothing", () => {
    // Not an error state. `curl https://short/abc` with no headers is a real
    // click, and §3 makes all six columns nullable so it can be recorded.
    expect(enrichClick(headers({}), PEPPER)).toEqual({
      country: null,
      referrerHost: null,
      deviceType: null,
      os: null,
      browser: null,
      ipHash: null,
    });
  });

  it("loses only the hash when the pepper is missing", () => {
    /*
     * THE PROPERTY THE WHOLE DESIGN OF `config.ts` EXISTS FOR. A missing
     * secret must not cost the five columns that do not depend on it — and the
     * tempting implementations (throw at the config read, throw in the
     * callback) both lose the entire row instead.
     */
    const result = enrichClick(
      headers({
        "x-vercel-ip-country": "US",
        referer: "https://example.com/",
        "user-agent": UA.chromeMac,
        "x-forwarded-for": "203.0.113.7",
      }),
      null,
    );

    expect(result.ipHash).toBe(null);
    expect(result).toMatchObject({
      country: "US",
      referrerHost: "example.com",
      deviceType: "desktop",
      os: "macOS",
      browser: "Chrome",
    });
  });

  it("never throws, whatever the headers say", () => {
    /*
     * THE LOAD-BEARING PROPERTY OF THIS MODULE, and the reason every parse
     * above is independently fallible.
     *
     * `recordClick` runs inside the redirect's `after()`, whose `catch` is
     * deliberately silent — so an exception thrown while parsing a header does
     * not degrade that field, it discards the click row. Every value below is
     * hostile: a referrer that is not a URL, a country too long for its
     * column, a quoted hint that is empty, an `x-forwarded-for` of only
     * separators, and a 4KB user-agent.
     */
    const hostile = headers({
      "x-vercel-ip-country": "NOT-A-COUNTRY",
      referer: "%%%",
      "user-agent": `${"A".repeat(4096)} Android Mobile`,
      "sec-ch-ua-mobile": '"'.repeat(8),
      "sec-ch-ua-platform": '""',
      "x-forwarded-for": ",,, ,",
      "x-real-ip": "   ",
    });

    expect(() => enrichClick(hostile, PEPPER)).not.toThrow();

    const result = enrichClick(hostile, PEPPER);
    expect(result.country).toBe(null);
    expect(result.referrerHost).toBe(null);
    expect(result.ipHash).toBe(null);
    // The 4KB UA still parses, because nothing in the parse is length-bounded.
    expect(result.deviceType).toBe("mobile");
  });
});

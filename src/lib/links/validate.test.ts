import { describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import {
  dateInputFromInstant,
  instantFromDateInput,
  instantFromExpiry,
  isSlugShaped,
  normaliseExpiry,
  sameExpiryDay,
  showableExpiry,
} from "@/lib/links/validate";

/**
 * The suite runs at `America/Los_Angeles` (see `vitest.config.mts`), which is
 * the point: a date entered as a calendar day and stored as an instant is only
 * ever wrong at an offset, and both bugs these tests cover passed at UTC.
 */
const NOW = new Date("2026-12-01T19:00:00.000Z"); // 1 Dec, 11:00 in Los Angeles

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (!isApiError(error)) throw error;
    return { code: error.code, message: error.message };
  }
  throw new Error("expected a refusal, got none");
};

describe("the expiry a form submits", () => {
  it("accepts tomorrow", () => {
    // The whole bug: parsed as UTC midnight, tomorrow is *earlier* than the
    // end of today anywhere west of Greenwich, and was refused as past.
    expect(normaliseExpiry("2026-12-02", NOW)).not.toBeNull();
  });

  it("accepts tomorrow late in the evening, when UTC is already there", () => {
    // 1 Dec, 22:00 in Los Angeles — by which point UTC midnight on the 2nd
    // has passed, so parsing the picked day as a UTC instant puts it in the
    // past. This is the hour the refusal actually showed up in.
    const lateEvening = new Date("2026-12-02T06:00:00.000Z");
    expect(normaliseExpiry("2026-12-02", lateEvening)).not.toBeNull();
  });

  it("ends the chosen day where the user is, not in UTC", () => {
    const stored = normaliseExpiry("2026-12-25", NOW);

    // Stored as the instant the 25th starts in UTC, this read back as the
    // 24th in the list — the form and the table disagreeing about the day
    // that had just been typed in.
    expect(new Date(stored!).toDateString()).toBe("Fri Dec 25 2026");
    expect(stored).toBe(new Date(2026, 11, 25, 23, 59, 59, 999).toISOString());
  });

  it("allows today, which means tonight", () => {
    expect(normaliseExpiry("2026-12-01", NOW)).not.toBeNull();
  });

  it("refuses a day already gone", () => {
    expect(refusal(() => normaliseExpiry("2026-11-30", NOW))).toEqual({
      code: "invalid-expiry",
      message: "Pick today or a later date, or leave it empty.",
    });
  });

  it("refuses a day that does not exist, rather than the day it rolls into", () => {
    // `new Date(2027, 1, 31)` is quietly 3 March 2027 — a date in the
    // future, so without the check it is accepted and stored as a day the
    // user never picked. A February date this year would have been refused
    // either way, for being in the past, which is the wrong reason.
    expect(refusal(() => normaliseExpiry("2027-02-31", NOW))).toEqual({
      code: "invalid-expiry",
      message: "That is not a date.",
    });
  });

  it("refuses something that is not a date at all", () => {
    expect(refusal(() => normaliseExpiry("next tuesday", NOW)).code).toBe(
      "invalid-expiry",
    );
  });

  it("reads an empty field as never stopping", () => {
    expect(normaliseExpiry("", NOW)).toBeNull();
    expect(normaliseExpiry("   ", NOW)).toBeNull();
    expect(normaliseExpiry(null, NOW)).toBeNull();
    expect(normaliseExpiry(undefined, NOW)).toBeNull();
  });
});

describe("an expiry that is already a timestamp", () => {
  it("refuses one only `new Date` would read, rather than storing it", () => {
    // Stored, a lax parse is worse than displayed: this is the value the
    // redirect will judge a link by.
    expect(refusal(() => normaliseExpiry("31 Dec 2026 junk", NOW))).toEqual({
      code: "invalid-expiry",
      message: "That is not a date.",
    });
  });

  it("keeps the instant rather than rounding it to a day", () => {
    // A value read out of the database and sent back is a moment, not a
    // calendar day; treating it as one would move it by hours.
    const instant = "2026-12-20T08:30:00.000Z";
    expect(normaliseExpiry(instant, NOW)).toBe(instant);
  });

  it("still refuses one in the past", () => {
    expect(
      refusal(() => normaliseExpiry("2026-11-01T08:30:00.000Z", NOW)).code,
    ).toBe("invalid-expiry");
  });
});

describe("what the form sends for a picked date", () => {
  it("converts the day to the instant it ends where the picker is", () => {
    // The server runs at UTC and a bare date does not say whose calendar it
    // belongs to, so the browser resolves it before it goes on the wire.
    expect(instantFromDateInput("2026-12-25")).toBe(
      new Date(2026, 11, 25, 23, 59, 59, 999).toISOString(),
    );
  });

  it("passes a day that does not exist through for validation to refuse", () => {
    // Converting it here would turn 31 February into 3 March on the way out,
    // and the refusal would never happen.
    expect(instantFromDateInput("2027-02-31")).toBe("2027-02-31");
  });

  it("leaves anything that is not a picked date alone", () => {
    const instant = "2026-12-20T08:30:00.000Z";
    expect(instantFromDateInput(instant)).toBe(instant);
    expect(instantFromDateInput("next tuesday")).toBe("next tuesday");
  });
});

describe("reading an expiry back out of a URL", () => {
  it("reads a date as that day where the reader is", () => {
    expect(instantFromExpiry("2026-10-31")).toBe(
      instantFromDateInput("2026-10-31"),
    );
  });

  it("keeps an instant as the moment it already is", () => {
    const instant = "2026-11-01T06:59:59.999Z";
    expect(instantFromExpiry(instant)).toBe(instant);
  });

  it("answers null for something only `new Date` would accept", () => {
    // `new Date("31 Dec 2026 junk")` is 1 July 2026 — a date nobody wrote,
    // arriving from a query string and printed back as fact.
    expect(instantFromExpiry("31 Dec 2026 junk")).toBeNull();
    expect(instantFromExpiry("December 2026")).toBeNull();
  });

  it("answers null for a value that is not a date at all", () => {
    // `new Date("garbage")` is Invalid Date, and formatting that throws
    // `RangeError` — which took the whole 410 page down.
    expect(instantFromExpiry("garbage")).toBeNull();
  });

  it("answers null for a day that does not exist", () => {
    // `new Date("2026-02-31")` is quietly 2 March, so this was shown to a
    // reader as a date nobody had picked.
    expect(instantFromExpiry("2026-02-31")).toBeNull();
  });

  it("answers null for a timestamp whose day does not exist", () => {
    // Correctly shaped and silently 3 March, which the 410 page would have
    // printed as the day its owner chose.
    expect(instantFromExpiry("2026-02-31T12:00:00Z")).toBeNull();
  });

  it("answers null for an hour that does not exist", () => {
    // `T24:00:00Z` parses as midnight the next day.
    expect(instantFromExpiry("2026-10-31T24:00:00Z")).toBeNull();
    expect(instantFromExpiry("2026-10-31T12:60:00Z")).toBeNull();
  });

  it("reads the precisions and offsets a database actually returns", () => {
    // Postgres serialises microseconds, and an offset can be written three
    // ways. Refusing these would break the GET-then-PATCH round trip.
    expect(
      instantFromExpiry("2026-10-31T23:59:59.999999+00:00"),
    ).not.toBeNull();
    expect(instantFromExpiry("2026-10-31T23:59:59.9Z")).not.toBeNull();
  });

  it("refuses an offset with no minutes, which `Date` cannot read either", () => {
    // Valid ISO 8601 and still unparseable, so accepting the shape would be a
    // rule claiming more than it keeps.
    expect(instantFromExpiry("2026-10-31T23:59:59+00")).toBeNull();
    expect(instantFromExpiry("2026-10-31T23:59:59-0730")).not.toBeNull();
  });

  it("answers null for anything that is not a string", () => {
    // A query string can repeat a key, which gives an array.
    expect(instantFromExpiry(["2026-10-31"])).toBeNull();
    expect(instantFromExpiry(undefined)).toBeNull();
    expect(instantFromExpiry(null)).toBeNull();
    expect(instantFromExpiry("  ")).toBeNull();
  });

  it("does not judge whether the moment has passed, unlike setting one", () => {
    // Every date on the 410 page is in the past; that is the point of it.
    expect(instantFromExpiry("2020-01-01")).not.toBeNull();
  });
});

describe("re-sending an expiry that has already passed", () => {
  it("is allowed for the same day, and refused for a new one", () => {
    const gone = new Date(2026, 10, 20, 23, 59, 59, 999).toISOString();

    expect(normaliseExpiry(gone, NOW, { allowPast: true })).toBe(gone);
    expect(refusal(() => normaliseExpiry(gone, NOW)).code).toBe(
      "invalid-expiry",
    );
  });
});

describe("telling an edited expiry from one sent back unchanged", () => {
  it("matches a date field against the timestamp it was filled from", () => {
    // An edit form shows "2026-12-25" for a link stored as the end of that
    // day. Sending it back is not a change.
    const stored = normaliseExpiry("2026-12-25", NOW);
    expect(sameExpiryDay("2026-12-25", stored)).toBe(true);
  });

  it("does not match a different day", () => {
    const stored = normaliseExpiry("2026-12-25", NOW);
    expect(sameExpiryDay("2026-12-26", stored)).toBe(false);
  });

  it("treats a cleared expiry as a change, in both directions", () => {
    expect(sameExpiryDay(null, "2026-12-25")).toBe(false);
    expect(sameExpiryDay("2026-12-25", null)).toBe(false);
    expect(sameExpiryDay(null, null)).toBe(false);
  });
});

describe("a slug that arrived in a URL", () => {
  it("accepts what §4 allows", () => {
    expect(isSlugShaped("Xk3pQ9a")).toBe(true);
    expect(isSlugShaped("meetup-oct")).toBe(true);
    expect(isSlugShaped("a_b-1")).toBe(true);
  });

  it("refuses anything that could not be a short code", () => {
    // The 410 page prints this as one of our own addresses, so a stranger
    // must not be able to put arbitrary text there.
    expect(isSlugShaped("not a slug")).toBe(false);
    expect(isSlugShaped("ab")).toBe(false);
    expect(isSlugShaped("x".repeat(33))).toBe(false);
    expect(isSlugShaped("spaced out/../etc")).toBe(false);
    expect(isSlugShaped(["Xk3pQ9a"])).toBe(false);
    expect(isSlugShaped(undefined)).toBe(false);
  });
});

describe("the expiry a page can show", () => {
  it("keeps a calendar day as a day, so no zone decides what it means", () => {
    expect(showableExpiry("2026-10-31")).toBe("2026-10-31");
  });

  it("canonicalises an instant, and does not hand back the caller's copy", () => {
    // The predicate this replaced judged the trimmed value and left the
    // caller holding the untrimmed one, so whitespace `trim` removes and
    // `Date` refuses was approved and then thrown on by the formatter.
    expect(showableExpiry("\u20282026-10-31")).toBe("2026-10-31");
    expect(showableExpiry(" 2026-10-31T23:59:59+00:00 ")).toBe(
      "2026-10-31T23:59:59.000Z",
    );
  });

  it("answers null for everything it cannot read", () => {
    expect(showableExpiry("2026-02-31")).toBeNull();
    expect(showableExpiry("31 Dec 2026 junk")).toBeNull();
    expect(showableExpiry(undefined)).toBeNull();
  });
});

describe("filling a date input from a stored expiry", () => {
  it("gives back the day that was picked, not the UTC one", () => {
    // The stored value is the last moment of 25 December locally, which is a
    // December 26th instant in UTC. Reading it back through `toISOString`
    // would show the owner a day they did not choose — the same off-by-one as
    // writing it, in reverse.
    const stored = instantFromDateInput("2026-12-25");
    expect(dateInputFromInstant(stored)).toBe("2026-12-25");
  });

  it("round-trips, so opening and saving an untouched form changes nothing", () => {
    for (const day of ["2026-01-01", "2026-06-15", "2026-12-31"]) {
      const stored = instantFromDateInput(day);
      expect(instantFromDateInput(dateInputFromInstant(stored))).toBe(stored);
    }
  });

  it("reads no expiry as an empty field", () => {
    expect(dateInputFromInstant(null)).toBe("");
    expect(dateInputFromInstant("not a date")).toBe("");
  });
});

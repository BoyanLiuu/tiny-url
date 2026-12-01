import { describe, expect, it } from "vitest";

import { isApiError } from "@/lib/api/types";
import {
  instantFromDateInput,
  normaliseExpiry,
  sameExpiryDay,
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

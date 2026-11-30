import { beforeEach, describe, expect, it } from "vitest";

import {
  clearMockLinks,
  configureMock,
  MOCK_HOST,
  MOCK_OWNER_ID,
  resetMock,
} from "@/lib/api/mock";
import {
  createLink,
  deleteLink,
  getStats,
  listLinks,
  updateLink,
} from "@/lib/api/links";
import { type ApiErrorCode, isApiError } from "@/lib/api/types";

/** Latency is the point of the mock, but not of these tests. */
beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
});

const expectApiError = async (call: Promise<unknown>, code: ApiErrorCode) => {
  await expect(call).rejects.toSatisfy(
    (error: unknown) => isApiError(error) && error.code === code,
  );
};

describe("create then list", () => {
  it("puts a new link at the top of the list", async () => {
    const before = await listLinks();
    const created = await createLink({ url: "https://example.com/a" });
    const after = await listLinks();

    expect(after.totalLinks).toBe(before.totalLinks + 1);
    expect(after.links[0].slug).toBe(created.slug);
  });

  it("returns a short URL on this app's own host", async () => {
    const created = await createLink({ url: "https://example.com/a" });
    expect(created.shortUrl).toBe(`https://${MOCK_HOST}/${created.slug}`);
  });

  it("generates a six-character slug when no alias is given", async () => {
    const created = await createLink({ url: "https://example.com/a" });
    expect(created.slug).toHaveLength(6);
  });

  it("honours a custom alias", async () => {
    const created = await createLink({
      url: "https://example.com/a",
      slug: "spring",
    });
    expect(created.slug).toBe("spring");
  });
});

describe("ownership and expiry follow the session", () => {
  it("gives a signed-in creator a link with no end date", async () => {
    await createLink({ url: "https://example.com/a" });
    const { links } = await listLinks();

    expect(links[0].clerkUserId).toBe(MOCK_OWNER_ID);
    expect(links[0].expiresAt).toBeNull();
  });

  it("gives an anonymous creator an ownerless link that expires", async () => {
    configureMock({ signedIn: false });
    await createLink({ url: "https://example.com/a" });
    const { links } = await listLinks();

    expect(links[0].clerkUserId).toBeNull();
    expect(links[0].expiresAt).not.toBeNull();
  });
});

describe("the errors every screen has to render", () => {
  it("refuses a non-http scheme", async () => {
    await expectApiError(
      createLink({ url: "ftp://example.com" }),
      "invalid-url",
    );
  });

  it("refuses a private address", async () => {
    await expectApiError(
      createLink({ url: "http://192.168.1.1/admin" }),
      "private-address",
    );
  });

  it("refuses a link back at this host", async () => {
    await expectApiError(
      createLink({ url: `https://${MOCK_HOST}/Xk3pQ9a` }),
      "self-reference",
    );
  });

  it("refuses a taken alias", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "launch" }),
      "alias-taken",
    );
  });

  it("refuses an alias with illegal characters, as an alias not a URL", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "no spaces" }),
      "invalid-alias",
    );
  });

  it("refuses an alias shorter than the three characters §4 specifies", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "ab" }),
      "invalid-alias",
    );
  });

  it("refuses an alias longer than the thirty-two §4 specifies", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "a".repeat(33) }),
      "invalid-alias",
    );
  });

  it("accepts an alias at each end of the specified range", async () => {
    const shortest = await createLink({
      url: "https://example.com/a",
      slug: "abc",
    });
    const longest = await createLink({
      url: "https://example.com/b",
      slug: "a".repeat(32),
    });
    expect(shortest.slug).toBe("abc");
    expect(longest.slug).toHaveLength(32);
  });

  it("refuses a reserved alias", async () => {
    await expectApiError(
      createLink({ url: "https://example.com/a", slug: "dashboard" }),
      "alias-reserved",
    );
  });

  it("refuses a destination Safe Browsing would flag", async () => {
    await expectApiError(
      createLink({ url: "https://malware.example.com/x" }),
      "unsafe-destination",
    );
  });

  it("reports rate limiting rather than failing silently", async () => {
    configureMock({ failure: "rate-limit" });
    await expectApiError(
      createLink({ url: "https://example.com/a" }),
      "rate-limited",
    );
  });

  it("fails the list when asked to, for the error state", async () => {
    configureMock({ failure: "list" });
    await expectApiError(listLinks(), "unavailable");
  });

  it("fails stats independently of the list", async () => {
    configureMock({ failure: "stats" });
    const { links } = await listLinks();
    expect(links.length).toBeGreaterThan(0);
    await expectApiError(getStats("lnk_1", "30d"), "unavailable");
  });
});

describe("update and delete", () => {
  it("changes a destination", async () => {
    const updated = await updateLink("lnk_1", {
      destinationUrl: "https://example.com/moved",
    });
    expect(updated.destinationUrl).toBe("https://example.com/moved");
  });

  it("validates a new destination the same way creation does", async () => {
    await expectApiError(
      updateLink("lnk_1", { destinationUrl: "http://127.0.0.1:3000" }),
      "private-address",
    );
  });

  it("switches a link off without removing it", async () => {
    await updateLink("lnk_1", { isActive: false });
    const { links, totalLinks } = await listLinks();

    expect(totalLinks).toBe(5);
    expect(links.find((link) => link.id === "lnk_1")?.isActive).toBe(false);
  });

  it("frees the alias on delete, so the same one can be claimed again", async () => {
    await deleteLink("lnk_2");
    const created = await createLink({
      url: "https://example.com/again",
      slug: "launch",
    });
    expect(created.slug).toBe("launch");
  });

  it("reports a missing link rather than resolving", async () => {
    await expectApiError(deleteLink("lnk_nope"), "not-found");
  });
});

describe("stats", () => {
  it("leaves quiet days out of the series, because gaps are filled client-side", async () => {
    const stats = await getStats("lnk_1", "30d");
    const days = stats.series.map((point) => point.day);

    expect(days.length).toBeGreaterThan(0);
    expect(days.length).toBeLessThan(30);
    expect(new Set(days).size).toBe(days.length);
  });

  it("returns the series in ascending date order", async () => {
    const stats = await getStats("lnk_1", "30d");
    const days = stats.series.map((point) => point.day);

    expect(days).toEqual([...days].sort());
  });

  it("counts fewer unique visitors than clicks", async () => {
    const stats = await getStats("lnk_1", "30d");
    expect(stats.uniqueVisitors).toBeLessThan(stats.totalClicks);
  });

  it("gives a link with no clicks an empty series, for the empty state", async () => {
    const stats = await getStats("lnk_5", "30d");
    expect(stats.series).toEqual([]);
    expect(stats.totalClicks).toBe(0);
  });

  it("narrows the series as the range narrows", async () => {
    const month = await getStats("lnk_1", "30d");
    const week = await getStats("lnk_1", "7d");
    expect(week.series.length).toBeLessThan(month.series.length);
  });
});

describe("the states the design file draws", () => {
  it("can present an empty list", async () => {
    clearMockLinks();
    const { links, totalLinks } = await listLinks();

    expect(links).toEqual([]);
    expect(totalLinks).toBe(0);
  });

  it("takes time when latency is configured", async () => {
    configureMock({ latencyMs: 30 });
    const started = Date.now();
    await listLinks();
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
  });
});

import { shortOrigin } from "@/lib/links/short-host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LinkDetailView } from "@/components/link-detail-view";
import { getStats } from "@/lib/api/links";
import { configureMock, resetMock } from "@/lib/api/mock";

/*
 * THE SEAM IS STUBBED BACK TO THE MOCK.
 *
 * Step 7 made `listLinks`, `getLink`, `updateLink` and `deleteLink` real
 * `fetch` calls, so an unstubbed render asks jsdom to reach a server that is
 * not there. These tests are about what the SCREEN does with a realistic
 * answer — which field reports which failure, what survives a save, what the
 * cache does afterwards — and none of that is about HTTP.
 *
 * Pointed at the mock rather than a hand-written fake, because the mock is
 * where the realistic answers live: "frees the alias on delete" needs the
 * store, and so does every expiry case.
 */
vi.mock("@/lib/api/links", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/links")>();
  const mock = await import("@/lib/api/mock");
  return {
    ...actual,
    listLinks: mock.mockListLinks,
    getLink: mock.mockGetLink,
    updateLink: mock.mockUpdateLink,
    deleteLink: mock.mockDeleteLink,
    // Step 9 made `getStats` a real request too, so it joins the list. It was
    // the last function reaching the mock THROUGH the seam rather than being
    // pointed at it, which is the third time that has broken a test file here.
    getStats: mock.mockGetStats,
  };
});

const url = { search: "" };
const replace = vi.fn((href: string) => {
  url.search = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(url.search),
}));

/**
 * The chart cannot render here — Recharts measures its container and jsdom
 * reports zero — so it is replaced by something that records what it was
 * given. The bucket count it receives is the one thing about the chart this
 * page decides, and a wrong one pads or truncates it.
 */
const chartProps = vi.fn();
vi.mock("@/components/clicks-chart", () => ({
  ClicksChart: (props: { buckets: number; granularity: string }) => {
    chartProps(props);
    return null;
  },
}));

/**
 * Recharts measures its container, which jsdom reports as zero, so the chart
 * renders nothing here. These tests are about the page around it; the chart's
 * own arithmetic is `fillGaps`, tested directly.
 */
const renderDetail = (id = "lnk_1") => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <LinkDetailView id={id} />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
  url.search = "";
  replace.mockClear();
  chartProps.mockClear();
});

describe("the header card", () => {
  it("names the link and shows its short address", async () => {
    renderDetail();

    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "EXPLAIN ANALYZE notes",
      ),
    );
    expect(screen.getByText(/Xk3pQ9a/)).toBeInTheDocument();
  });

  it("shows an em dash for a link with no title, named for screen readers", async () => {
    renderDetail("lnk_4");
    await waitFor(() =>
      expect(screen.getByText("No title")).toBeInTheDocument(),
    );
  });

  it("has no click-limit field, which could only ever read None", async () => {
    renderDetail();
    await waitFor(() => expect(screen.getByText("Made")).toBeInTheDocument());
    expect(screen.queryByText(/Click limit/i)).not.toBeInTheDocument();
  });

  it("reads Never when a link has no end date", async () => {
    renderDetail();
    await waitFor(() => expect(screen.getByText("Never")).toBeInTheDocument());
  });

  it("offers an edit route per link", async () => {
    renderDetail();
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Edit link" })).toHaveAttribute(
        "href",
        "/dashboard/lnk_1/edit",
      ),
    );
  });
});

describe("copying from the detail card", () => {
  it("says Copied rather than answering nothing", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
      writable: true,
    });

    renderDetail();
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument(),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Copy the link for EXPLAIN ANALYZE notes",
      }),
    );

    // This card had its own copy button, a bare `void writeText(...)` that
    // reported neither success nor failure — the third time that line was
    // written here. It shares the table's now.
    expect(writeText).toHaveBeenCalledWith(`${shortOrigin()}/Xk3pQ9a`);
    await waitFor(() => expect(screen.getByText("Copied")).toBeInTheDocument());
  });
});

describe("the figures", () => {
  it("does not claim unique visitors are counted per day", async () => {
    renderDetail();

    await waitFor(() =>
      expect(screen.getByText("Unique visitors")).toBeInTheDocument(),
    );
    // The pepper is constant so a unique count holds over any range; the
    // design's "once per visitor per day" describes the rejected salt.
    expect(
      screen.getByText("counted once per visitor, across the whole range"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/per visitor per day/)).not.toBeInTheDocument();
  });

  it("counts fewer unique visitors than clicks", async () => {
    renderDetail();
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Summary for this range" }),
      ).toBeInTheDocument(),
    );

    // "Clicks" is also a column header in all three breakdown tables, so the
    // figures are read from their own region rather than from the whole page.
    const summary = screen.getByRole("region", {
      name: "Summary for this range",
    });
    const figures = within(summary)
      .getAllByText(/^[\d,]+$/)
      .map((node) => Number(node.textContent?.replace(/\D/g, "")));

    expect(figures.length).toBeGreaterThanOrEqual(2);
    expect(figures[1]).toBeLessThan(figures[0]);
  });
});

describe("the range lives in the URL", () => {
  it("defaults to 30 days without putting it in the URL", async () => {
    renderDetail();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "30 days" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(url.search).toBe("");
  });

  it("writes a chosen range to the URL", async () => {
    renderDetail();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "24 hours" }),
      ).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole("button", { name: "24 hours" }));
    expect(url.search).toContain("range=24h");
  });

  it("drops the range from the URL when it returns to the default", async () => {
    url.search = "range=7d";
    renderDetail();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: "30 days" }));
    expect(url.search).not.toContain("range");
  });

  it("reads the range from the URL on first render", async () => {
    url.search = "range=24h";
    renderDetail();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "24 hours" })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(screen.getByText("The last 24 hours, by hour.")).toBeInTheDocument();
  });

  it("says how quiet days are drawn for the day ranges", async () => {
    renderDetail();
    await waitFor(() =>
      expect(
        screen.getByText("The last 30 days, quiet days shown as zero."),
      ).toBeInTheDocument(),
    );
  });
});

describe("the states the design draws", () => {
  it("announces that the clicks are loading", () => {
    configureMock({ latencyMs: 60 });
    renderDetail();
    expect(screen.getByRole("status")).toHaveTextContent("Loading the clicks");
  });

  it("says the link still works when the numbers fail", async () => {
    configureMock({ failure: "stats" });
    renderDetail();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The clicks didn’t load",
      ),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /still redirects and every click is still counted/,
    );
  });

  it("keeps the header card while only the stats fail", async () => {
    configureMock({ failure: "stats" });
    renderDetail();

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    // Two queries, two cache keys: the link is still there to read.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "EXPLAIN ANALYZE notes",
    );
  });

  it("offers a longer range when nothing happened in this one", async () => {
    renderDetail("lnk_5");

    await waitFor(() =>
      expect(screen.getByText("No clicks in this range")).toBeInTheDocument(),
    );
    expect(screen.getByText(/Try a longer one/)).toBeInTheDocument();
  });

  it("reports a link that is not there without pretending it ended", async () => {
    renderDetail("lnk_nope");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "That link is not here",
      ),
    );
    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
  });
});

describe("the breakdowns", () => {
  it("shows the three §7 lists and no others", async () => {
    renderDetail();

    await waitFor(() =>
      expect(screen.getByText("Where clicks came from")).toBeInTheDocument(),
    );
    expect(screen.getByText("Countries")).toBeInTheDocument();
    expect(screen.getByText("Devices")).toBeInTheDocument();
    // Stored on `clicks`, but neither §7 nor the design has a table for them.
    expect(screen.queryByText(/Operating system/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Browser/i)).not.toBeInTheDocument();
  });

  it("labels a null referrer as the design does", async () => {
    renderDetail();
    await waitFor(() =>
      expect(screen.getByText("Direct or unknown")).toBeInTheDocument(),
    );
  });

  it("shares sum to about a hundred per cent", async () => {
    renderDetail();
    await waitFor(() =>
      expect(screen.getByText("Where clicks came from")).toBeInTheDocument(),
    );

    const table = screen.getByText("Where clicks came from").closest("section");
    const shares = within(table as HTMLElement)
      .getAllByText(/^\d+%$/)
      .map((cell) => Number(cell.textContent?.replace("%", "")));

    const sum = shares.reduce((total, share) => total + share, 0);
    // Rounded per row, so exactly 100 is not required — but a long way off
    // would mean the shares are computed against the wrong total.
    expect(sum).toBeGreaterThan(95);
    expect(sum).toBeLessThan(105);
  });
});

describe("what the chart is told", () => {
  it("takes the bucket count from the answer, not from a table of its own", async () => {
    // `lnk_3` was made 8 days ago, so its all-time window is its age. A
    // client-side table said 45 and the chart drew days before it existed.
    url.search = "range=all";
    renderDetail("lnk_3");

    await waitFor(() => expect(chartProps).toHaveBeenCalled());
    const stats = await getStats("lnk_3", "all");
    expect(chartProps.mock.calls.at(-1)?.[0]).toMatchObject({
      buckets: stats.buckets,
      granularity: "day",
    });
    expect(stats.buckets).toBeLessThan(45);
  });

  it("asks for hours in the 24-hour range", async () => {
    url.search = "range=24h";
    renderDetail();

    await waitFor(() => expect(chartProps).toHaveBeenCalled());
    expect(chartProps.mock.calls.at(-1)?.[0]).toMatchObject({
      buckets: 24,
      granularity: "hour",
    });
  });
});

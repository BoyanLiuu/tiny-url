import { shortHost } from "@/lib/links/short-host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EditLinkView } from "@/components/edit-link-view";
import { getLink, listLinks } from "@/lib/api/links";
import { configureMock, resetMock } from "@/lib/api/mock";
import { dateInputFromInstant } from "@/lib/links/validate";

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
  };
});

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const renderEdit = (id = "lnk_1") => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <EditLinkView id={id} />
    </QueryClientProvider>,
  );
};

const settled = () =>
  waitFor(() => expect(screen.getByLabelText(/^Long address/)).toBeEnabled());

beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
  push.mockClear();
});

describe("what the form opens with", () => {
  it("is filled from the link, not empty", async () => {
    const link = await getLink("lnk_1");
    renderEdit();
    await settled();

    expect(screen.getByLabelText(/^Long address/)).toHaveValue(
      link.destinationUrl,
    );
    expect(screen.getByLabelText(/^Title/)).toHaveValue(link.title);
    expect(screen.getByLabelText("Link is live")).toBeChecked();
  });

  it("shows an end date as the day its owner picked", async () => {
    const link = await getLink("lnk_2");
    renderEdit("lnk_2");
    await settled();

    // Stored as the last moment of that day locally, so reading it back any
    // other way would show a different day than the one chosen.
    expect(screen.getByLabelText(/^Stop on/)).toHaveValue(
      dateInputFromInstant(link.expiresAt),
    );
  });

  it("shows the short address without offering to change it", async () => {
    renderEdit();
    await settled();

    expect(screen.getByText(`${shortHost()}/Xk3pQ9a`)).toBeVisible();
    // §7's PATCH takes no slug, and §3 is why: the address is the one thing a
    // link cannot take back once it is shared.
    expect(screen.queryByLabelText(/^Alias/)).not.toBeInTheDocument();
    expect(screen.getByText(/cannot change/)).toBeVisible();
  });

  it("has no click-limit field, which was cut with max_clicks", async () => {
    renderEdit();
    await settled();
    expect(screen.queryByLabelText(/Stop after/)).not.toBeInTheDocument();
  });
});

describe("saving", () => {
  it("keeps the change and goes back to the link", async () => {
    renderEdit();
    await settled();

    const title = screen.getByLabelText(/^Title/);
    await userEvent.clear(title);
    await userEvent.type(title, "Index notes, renamed");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/lnk_1"));
    expect((await getLink("lnk_1")).title).toBe("Index notes, renamed");
  });

  it("switches a link off without losing it", async () => {
    renderEdit();
    await settled();

    await userEvent.click(screen.getByLabelText("Link is live"));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    const link = await getLink("lnk_1");
    expect(link.isActive).toBe(false);
    expect((await listLinks()).totalLinks).toBe(5);
  });

  it("clears an end date when the field is emptied", async () => {
    renderEdit("lnk_2");
    await settled();

    await userEvent.clear(screen.getByLabelText(/^Stop on/));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await getLink("lnk_2")).expiresAt).toBeNull();
  });

  it("leaves an untouched end date exactly as it was", async () => {
    const before = await getLink("lnk_2");
    renderEdit("lnk_2");
    await settled();

    await userEvent.type(screen.getByLabelText(/^Title/), " (again)");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    // A day has no time of day, so converting the shown day back would move a
    // 09:00 expiry to 23:59:59.999 — and for a link that expired earlier
    // today, into the future.
    expect((await getLink("lnk_2")).expiresAt).toBe(before.expiresAt);
  });

  it("does not revive an expired link by saving something else", async () => {
    const before = await getLink("lnk_4");
    renderEdit("lnk_4");
    await settled();

    await userEvent.type(screen.getByLabelText(/^Title/), "Retired");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    const after = await getLink("lnk_4");
    expect(after.expiresAt).toBe(before.expiresAt);
    expect(new Date(after.expiresAt!).getTime()).toBeLessThan(Date.now());
  });

  it("saves an expired link without making its date the problem", async () => {
    // `lnk_4` expired two days ago, so the form opens with a past date and
    // sends it straight back. Judging that again would make a link
    // unsaveable exactly once it had expired.
    renderEdit("lnk_4");
    await settled();

    const title = screen.getByLabelText(/^Title/);
    await userEvent.type(title, "Spring promo, retired");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/lnk_4"));
    expect((await getLink("lnk_4")).title).toBe("Spring promo, retired");
  });

  it("reports a destination the rules refuse, against its own field", async () => {
    renderEdit();
    await settled();

    const address = screen.getByLabelText(/^Long address/);
    await userEvent.clear(address);
    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(
        document.getElementById("edit-destination-help"),
      ).toHaveTextContent(/Private and local/),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("asks for an address rather than sending an empty one", async () => {
    renderEdit();
    await settled();

    await userEvent.clear(screen.getByLabelText(/^Long address/));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(document.getElementById("edit-destination-help")).toHaveTextContent(
      "A link has to point somewhere.",
    );
    expect(push).not.toHaveBeenCalled();
  });
});

describe("deleting from the settings screen", () => {
  it("leaves without waiting on the deleted link to be refetched", async () => {
    // The app retries a failed query three times. Invalidating the active
    // `["link", id]` query after deleting it refetched a 404 that many times
    // and the navigation waited on it: seven seconds, with "That link is not
    // here" on screen for most of them.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: 3 }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <EditLinkView id="lnk_1" />
      </QueryClientProvider>,
    );
    await settled();

    await userEvent.click(screen.getByRole("button", { name: "Delete link" }));
    await userEvent.type(screen.getByLabelText(/Type the alias/), "Xk3pQ9a");
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"), {
      timeout: 1500,
    });
    expect(client.getQueryData(["link", "lnk_1"])).toBeUndefined();
  });

  it("asks first, with the same warning the list gives", async () => {
    renderEdit();
    await settled();

    await userEvent.click(screen.getByRole("button", { name: "Delete link" }));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Delete this link?");
    expect(dialog).toHaveTextContent(/cannot be undone/);
  });

  it("removes the link and goes to the list, not back to it", async () => {
    renderEdit();
    await settled();

    await userEvent.click(screen.getByRole("button", { name: "Delete link" }));
    await userEvent.type(screen.getByLabelText(/Type the alias/), "Xk3pQ9a");
    await userEvent.click(
      screen.getByRole("button", { name: "Delete for good" }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect((await listLinks()).totalLinks).toBe(4);
  });

  it("offers switching off as the reversible alternative", async () => {
    renderEdit();
    await settled();

    expect(screen.getByText(/switch it off above/)).toBeVisible();
  });
});

describe("a link that is not there", () => {
  it("says so without pretending it ended", async () => {
    renderEdit("lnk_nope");

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "That link is not here",
      ),
    );
    // §3: a deleted link reads as never having existed.
    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to your links" }),
    ).toHaveAttribute("href", "/dashboard");
  });
});

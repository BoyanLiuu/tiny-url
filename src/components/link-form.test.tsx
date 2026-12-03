import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LinkForm } from "@/components/link-form";
import { createLink } from "@/lib/api/links";
import { configureMock, resetMock } from "@/lib/api/mock";

/*
 * `useAuth` stubbed, because this form now asks Clerk whether there is a
 * session and these tests render it without `ClerkProvider` — which is the
 * point of the provider living in the dashboard layout rather than at the
 * root. Signed in is the case this screen exists for; the anonymous hint has
 * its own test below.
 */
const session = { isLoaded: true, isSignedIn: true };
vi.mock("@clerk/nextjs", () => ({ useAuth: () => session }));

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

/**
 * The seam, wrapped so the call can be inspected — and pointed at the MOCK.
 *
 * What the form sends is the thing under test for the expiry: the mock
 * normalises a bare date and an instant to the same value because it runs in
 * the browser's own timezone, so only the argument shows which one crossed the
 * boundary.
 *
 * `mockCreateLink` and not `actual.createLink`, because that became a real
 * `fetch("/api/links")` at step 6 — wrapping it asked jsdom to reach a server
 * that is not there, and every submit came back as "that didn't go through".
 */
vi.mock("@/lib/api/links", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/links")>();
  const { mockCreateLink } = await import("@/lib/api/mock");
  return { ...actual, createLink: vi.fn(mockCreateLink) };
});

const renderForm = (
  client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  }),
) => {
  render(
    <QueryClientProvider client={client}>
      <LinkForm />
    </QueryClientProvider>,
  );

  return {
    address: screen.getByLabelText(/^Long address/),
    title: screen.getByLabelText(/^Title/),
    alias: screen.getByLabelText(/^Alias/),
    stopOn: screen.getByLabelText(/^Stop on/),
    submit: screen.getByRole("button", { name: "Create link" }),
  };
};

/** The message a field is actually describing, not merely one on the page. */
const helpFor = (id: string) => document.getElementById(`${id}-help`);

beforeEach(() => {
  resetMock();
  /*
   * `signedIn` SET EXPLICITLY, not inherited. Step 6 flipped the default to
   * `false`, because the real create route is anonymous until Clerk lands —
   * and these tests cover the signed-in form, so they say so. A test that
   * leans on a default it does not name breaks when something unrelated
   * changes its mind.
   */
  configureMock({ latencyMs: 0, signedIn: true });
  push.mockClear();
  vi.mocked(createLink).mockClear();
});

describe("what the design draws but this does not", () => {
  it("has no click-limit field, which was cut with max_clicks", () => {
    renderForm();
    expect(screen.queryByLabelText(/Stop after/)).not.toBeInTheDocument();
  });

  it("has no live toggle, since a link cannot be created already paused", () => {
    renderForm();
    expect(screen.queryByLabelText(/Link is live/)).not.toBeInTheDocument();
  });

  it("promises a six-character code, not the design's seven", () => {
    renderForm();
    expect(helpFor("alias")).toHaveTextContent("random six-character one");
  });
});

describe("reporting every failure from one submit", () => {
  it("shows the address error and the alias error together", async () => {
    const { address, alias, submit } = renderForm();

    // The design's own error render: a scheme-less address and a reserved alias.
    await userEvent.type(address, "example.com/spring-sale");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(helpFor("destination")).toHaveTextContent(
        "That isn’t a full address",
      ),
    );
    expect(helpFor("alias")).toHaveTextContent("“api” is reserved");
  });

  it("marks every failed field invalid, not just the first", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "example.com/spring-sale");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(address).toHaveAttribute("aria-invalid", "true"),
    );
    expect(alias).toHaveAttribute("aria-invalid", "true");
  });

  it("reports a third field in the same pass", async () => {
    const { address, alias, stopOn, submit } = renderForm();

    await userEvent.type(address, "not a url at all");
    await userEvent.type(alias, "ab");
    await userEvent.type(stopOn, "2020-01-01");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(helpFor("expires")).toHaveTextContent(
        "Pick today or a later date, or leave it empty.",
      ),
    );
    expect(helpFor("alias")).toHaveTextContent("3 to 32 letters");
    expect(helpFor("destination")).toHaveTextContent("full address");
  });

  it("clears only the field being edited, leaving the others reported", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "example.com/spring-sale");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);
    await waitFor(() => expect(helpFor("alias")).toHaveTextContent("reserved"));

    await userEvent.type(address, "x");

    expect(address).toHaveAttribute("aria-invalid", "false");
    expect(alias).toHaveAttribute("aria-invalid", "true");
    expect(helpFor("alias")).toHaveTextContent("reserved");
  });

  it("reports an alias that is taken, which only the store knows", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "https://example.com/a");
    await userEvent.type(alias, "launch");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(helpFor("alias")).toHaveTextContent("already taken"),
    );
  });

  it("puts a failure that belongs to no field on the form", async () => {
    configureMock({ failure: "rate-limit" });
    const { address, submit } = renderForm();

    await userEvent.type(address, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        /more than 5 links in a minute/,
      ),
    );
  });
});

describe("a successful create", () => {
  it("sends the picked day as the instant it ends, not a bare date", async () => {
    const { address, stopOn, submit } = renderForm();

    await userEvent.type(address, "https://example.com/a");
    await userEvent.type(stopOn, "2030-06-15");
    await userEvent.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalled());
    // At step 6 this crosses to a function running at UTC, which cannot know
    // whose calendar "2030-06-15" was written on.
    expect(vi.mocked(createLink).mock.calls[0][0].expiresAt).toBe(
      new Date(2030, 5, 15, 23, 59, 59, 999).toISOString(),
    );
  });

  it("returns to the list", async () => {
    const { address, submit } = renderForm();

    await userEvent.type(address, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it("does not send a form with nothing in it at all", async () => {
    const { submit } = renderForm();

    await userEvent.click(submit);

    // Nothing else was entered, so a round trip could add nothing — and the
    // create endpoint allows five a minute.
    expect(
      screen.getByText("Add the address this link opens."),
    ).toBeInTheDocument();
    expect(createLink).not.toHaveBeenCalled();
  });

  it("asks for an address, in words about it being missing", async () => {
    const { submit } = renderForm();

    await userEvent.click(submit);

    // The validator can only say it does not parse, which is unhelpful when
    // there is nothing there.
    await waitFor(() =>
      expect(helpFor("destination")).toHaveTextContent(
        "Add the address this link opens.",
      ),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("reports the other fields too when the address is missing", async () => {
    const { alias, stopOn, submit } = renderForm();

    await userEvent.type(alias, "api");
    await userEvent.type(stopOn, "2020-01-01");
    await userEvent.click(submit);

    // Returning early on the empty address never reached these, so a blank
    // form reported one failure per submit — the thing this screen exists not
    // to do.
    await waitFor(() => expect(helpFor("alias")).toHaveTextContent(/reserved/));
    expect(helpFor("expires")).toHaveTextContent("Pick today or a later date");
    expect(helpFor("destination")).toHaveTextContent(
      "Add the address this link opens.",
    );
  });

  it("leaves the cached list stale, so the new link is on it", async () => {
    // `staleTime` is 30 seconds in `providers.tsx`, so arriving back at a
    // dashboard that had already loaded showed the links from before this
    // one, with a count to match, for half a minute.
    const client = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 30_000 },
        mutations: { retry: false },
      },
    });
    client.setQueryData(["links", { status: "all", q: "" }], {
      links: [],
      page: 1,
      pageSize: 20,
      totalLinks: 0,
      counts: { all: 0, live: 0, ended: 0 },
    });

    const { address, submit } = renderForm(client);
    await userEvent.type(address, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(
      client.getQueryState(["links", { status: "all", q: "" }])?.isInvalidated,
    ).toBe(true);
  });
});

describe("where the focus goes when a submit fails", () => {
  it("moves to the first field that failed, not the last", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);

    // Both fields failed. Focus stays on the button unless something moves
    // it, and the first failure can be off screen, so a submit that reported
    // two errors read as a submit that did nothing at all.
    await waitFor(() => expect(helpFor("alias")).toHaveTextContent(/reserved/));
    expect(document.activeElement).toBe(address);
  });

  it("moves to the missing address when nothing was entered", async () => {
    const { address, submit } = renderForm();

    await userEvent.click(submit);

    expect(document.activeElement).toBe(address);
  });

  it("still moves it when the submit came from inside a field", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.type(alias, "api");
    // Enter from the alias field. macOS Safari and Firefox leave focus here
    // on a *click* too, so testing against "is an input focused" skipped the
    // move in those browsers and no jsdom test could see it.
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(helpFor("alias")).toHaveTextContent(/reserved/));
    expect(document.activeElement).toBe(address);
    expect(submit).toBeEnabled();
  });

  it("still moves it when the button blurred itself on being disabled", async () => {
    configureMock({ latencyMs: 30 });
    const { address, submit } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.click(submit);
    // Chrome focuses a clicked button, and `disabled` while the request runs
    // then blurs it to `<body>`. jsdom does not, so this does it by hand:
    // without the real browser's behaviour the guard looked fine and the
    // move never happened in Chrome.
    (document.activeElement as HTMLElement).blur();

    await waitFor(() =>
      expect(helpFor("destination")).toHaveTextContent(/Private and local/),
    );
    expect(document.activeElement).toBe(address);
    expect(submit).toBeEnabled();
  });

  it("leaves focus alone when the field it was submitted from is still being typed in", async () => {
    configureMock({ latencyMs: 30 });
    const { address, alias } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:300");
    await userEvent.type(alias, "api");
    await userEvent.keyboard("{Enter}");
    // Still in the alias field, still typing. Focus has not moved, so a guard
    // that only compares where the cursor is would have pulled it away
    // mid-word to report the address.
    await userEvent.type(alias, "-x");

    await waitFor(() =>
      expect(helpFor("destination")).toHaveTextContent(/Private and local/),
    );
    expect(document.activeElement).toBe(alias);
  });

  it("leaves focus alone once the user has started typing elsewhere", async () => {
    configureMock({ latencyMs: 30 });
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.click(submit);
    // The answer is still in flight; the user has moved on.
    alias.focus();

    await waitFor(() =>
      expect(helpFor("destination")).toHaveTextContent(/Private and local/),
    );
    expect(document.activeElement).toBe(alias);
  });
});

describe("an address that was left empty", () => {
  it("keeps the errors already on screen instead of replacing them", async () => {
    const { address, alias, submit } = renderForm();

    await userEvent.type(address, "http://127.0.0.1:3000");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);
    await waitFor(() => expect(helpFor("alias")).toHaveTextContent(/reserved/));

    await userEvent.clear(address);
    await userEvent.click(submit);

    // Nothing about an empty address makes a reserved alias acceptable, and
    // this screen's contract is that a submit leaves every failure on screen.
    expect(helpFor("destination")).toHaveTextContent(
      "Add the address this link opens.",
    );
    expect(helpFor("alias")).toHaveTextContent(/reserved/);
  });
});

describe("the alias field", () => {
  it("asks the keyboard not to capitalise or correct it", async () => {
    const { alias } = renderForm();

    // Aliases are case-sensitive, so a phone's capitalisation does not fail —
    // it quietly makes `/Launch` when `launch` was typed.
    expect(alias).toHaveAttribute("autocapitalize", "none");
    expect(alias).toHaveAttribute("autocorrect", "off");
    expect(alias).toHaveAttribute("autocomplete", "off");
    expect(alias).toHaveAttribute("spellcheck", "false");
  });
});

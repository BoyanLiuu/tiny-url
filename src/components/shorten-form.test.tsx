import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShortenForm } from "@/components/shorten-form";
import { createLink, listLinks } from "@/lib/api/links";
import { configureMock, MOCK_HOST, resetMock } from "@/lib/api/mock";

const RESTING_HELP =
  "http and https only. Private addresses and links to this site are refused.";

/**
 * `signedIn` IS NOW AN ARGUMENT, NOT A FIXTURE SETTING.
 *
 * These tests used to drive it with `configureMock({ signedIn: true })` —
 * steering the component through a global the component never mentioned. That
 * pattern has broken this project repeatedly: the same `signedIn` flag was
 * edited in a settings object literal at step 6 and did nothing, because
 * `resetMock()` runs at module load and reset it, with the comment explaining
 * the change sitting on a dead line.
 *
 * It defaults to `true` because most tests here are about the signed-in form,
 * and the ones that are not say so at the call site.
 */
const renderForm = ({
  signedIn = true,
  client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  }),
}: { signedIn?: boolean; client?: QueryClient } = {}) => {
  const onShortened = vi.fn();

  render(
    <QueryClientProvider client={client}>
      <ShortenForm
        onShortened={onShortened}
        /*
         * Already-resolved, so the three session slots settle on the first
         * flush and no test has to await them. The component takes a
         * promise because the page hands it one unawaited — that is what
         * keeps the form from being remounted when the session arrives.
         */
        signedIn={Promise.resolve(signedIn)}
      />
    </QueryClientProvider>,
  );

  const disclosure = screen.getByRole("button", { name: /^Add a/ });

  return {
    onShortened,
    input: screen.getByLabelText("Long link"),
    alias: screen.getByLabelText(/^Alias/),
    submit: screen.getByRole("button", { name: "Shorten" }),
    disclosure,
    /** The two fields behind the disclosure only exist while it is open. */
    toggleMore: () => userEvent.click(disclosure),
  };
};

const LIST_KEY = ["links", { status: "all", q: "" }];

const cachedEmptyList = (client: QueryClient) =>
  client.setQueryData(LIST_KEY, {
    links: [],
    page: 1,
    pageSize: 20,
    totalLinks: 0,
    counts: { all: 0, live: 0, ended: 0 },
  });

/*
 * The seam, wrapped so "this was never sent" can be asserted — and pointed at
 * the MOCK rather than the real one.
 *
 * `links.ts`'s `createLink` became a real `fetch("/api/links")` at step 6, so
 * wrapping the real one asked jsdom to reach a server that is not there and
 * every submit came back as "that didn't go through". These tests are about
 * what the FORM does with a realistic answer — reports every failed field,
 * clears only the one being edited, sends a picked day as an instant — and
 * none of that is about HTTP.
 *
 * `mockCreateLink` and not a hand-written fake, because the mock is where the
 * realistic answers live: "reports an alias that is taken, which only the
 * store knows" needs the store. The `vi.fn` wrapper is kept, which is what
 * `vi.mocked(createLink).mock.calls` reads.
 */
vi.mock("@/lib/api/links", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/links")>();
  const mock = await import("@/lib/api/mock");
  return {
    ...actual,
    createLink: vi.fn(mock.mockCreateLink),
    // These tests read the store back to check what was saved, and step 7
    // made the list a real `fetch` too.
    listLinks: mock.mockListLinks,
  };
});

beforeEach(() => {
  resetMock();
  /*
   * TWO DIFFERENT `signedIn`s, AND THEY ARE NOT THE SAME SWITCH.
   *
   * `renderForm`'s argument drives what the form DISPLAYS — the disclosure
   * label, the Title field, the expiry hint. The fixture's flag drives what
   * `mockCreateLink` ACCEPTS: anonymous creates carry §3's 30-day ceiling, so
   * with it unset the fake server rejected `2030-06-15` and two tests about
   * the panel failed on a validation error they were not about.
   *
   * Both are set to the signed-in reading here because that is what most of
   * this file covers; the tests about the anonymous form pass `signedIn: false`
   * at the call site. Nothing overrides the fixture's flag per-test any more —
   * an earlier version of this comment said one test did, which was already
   * untrue when I wrote it.
   */
  configureMock({ latencyMs: 0, signedIn: true });
  vi.mocked(createLink).mockClear();
});

describe("resting state", () => {
  it("shows the rules before anything is typed", () => {
    renderForm();
    expect(screen.getByText(RESTING_HELP)).toBeInTheDocument();
  });

  it("does not claim the field is invalid before it is used", () => {
    const { input } = renderForm();
    expect(input).toHaveAttribute("aria-invalid", "false");
  });
});

describe("a successful shorten", () => {
  it("hands the short URL back and clears the field", async () => {
    const { onShortened, input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a/very/long/address");
    await userEvent.click(submit);

    await waitFor(() => expect(onShortened).toHaveBeenCalledTimes(1));
    // The whole result crosses, not just the address: the server renders the
    // QR code on create, and the card needs it.
    /*
     * Against `MOCK_HOST`, because the VALUE under test comes from
     * `mockCreateLink`, which builds it from `MOCK_HOST`. Asserting
     * `shortOrigin()` here — which this briefly did — compared the fixture's
     * output against an environment variable: it passed only while the two
     * happened to coincide, and `NEXT_PUBLIC_SHORT_HOST=s.example` broke it.
     * The display host has its own tests; this one is about the whole result
     * crossing the boundary.
     */
    expect(onShortened.mock.calls[0][0].shortUrl).toContain(
      `https://${MOCK_HOST}/`,
    );
    expect(input).toHaveValue("");
  });
});

describe("while it is submitting", () => {
  it("marks the form busy, which a label change alone does not announce", async () => {
    configureMock({ latencyMs: 120 });
    const { input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    const form = input.closest("form");
    expect(form).toHaveAttribute("aria-busy", "false");

    await userEvent.click(submit);
    expect(form).toHaveAttribute("aria-busy", "true");

    await waitFor(() => expect(form).toHaveAttribute("aria-busy", "false"));
  });
});

describe("the errors the design draws", () => {
  it("asks for an address when the field is empty, in words about it", async () => {
    const { onShortened, submit } = renderForm();

    await userEvent.click(submit);

    await waitFor(() =>
      expect(
        screen.getByText("Paste the long address first."),
      ).toBeInTheDocument(),
    );
    expect(onShortened).not.toHaveBeenCalled();
  });

  it("reports the alias and the date too when the address is empty", async () => {
    const { alias, submit, toggleMore } = renderForm();

    await userEvent.type(alias, "api");
    await toggleMore();
    await userEvent.type(screen.getByLabelText(/^Stop on/), "2020-01-01");
    await userEvent.click(submit);

    // Returning early on the empty address never reached these, so a hero
    // submitted with three mistakes reported one of them.
    await waitFor(() =>
      expect(screen.getByText(/is reserved/)).toBeInTheDocument(),
    );
    expect(screen.getByText(/Pick today or a later date/)).toBeInTheDocument();
    expect(
      screen.getByText("Paste the long address first."),
    ).toBeInTheDocument();
  });

  it("opens the collapsed fields before moving focus into them", async () => {
    const { input, submit, toggleMore } = renderForm();

    await userEvent.type(input, "https://example.com/fine");
    await toggleMore();
    const stopOn = screen.getByLabelText(/^Stop on/);
    await userEvent.type(stopOn, "2020-01-01");
    // Put it away again: the only failure is now in a field nobody can see.
    await toggleMore();

    await userEvent.click(submit);

    await waitFor(() =>
      expect(screen.getByText(/Pick today or a later date/)).toBeVisible(),
    );
    // Opening and focusing in one batch left the field unmounted when the
    // focus call ran, so the move the comment promised did nothing.
    expect(document.activeElement).toBe(screen.getByLabelText(/^Stop on/));
  });

  it("reports a private address in the design's own words", async () => {
    const { input, submit } = renderForm();

    await userEvent.type(input, "http://192.168.1.1/admin");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(
        screen.getByText("Private and local addresses can’t be shortened."),
      ).toBeInTheDocument(),
    );
  });

  it("marks the field invalid and describes it through the help text", async () => {
    const { input, submit } = renderForm();

    await userEvent.type(input, "ftp://example.com");
    await userEvent.click(submit);

    await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
    // The message has to be reachable from the field, not merely on screen.
    expect(input).toHaveAttribute("aria-describedby", "long-url-help");
    expect(document.getElementById("long-url-help")).toHaveTextContent(
      "Only http and https links work here.",
    );
  });

  it("reports rate limiting rather than failing silently", async () => {
    configureMock({ failure: "rate-limit" });
    const { input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(
        screen.getByText(/more than 5 links in a minute/),
      ).toBeInTheDocument(),
    );
  });

  it("does not leak an unexpected error's own text", async () => {
    configureMock({ failure: "create" });
    const { input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(
        screen.getByText("Could not reach the server. Try again."),
      ).toBeInTheDocument(),
    );
  });

  it("clears the error as soon as the field is edited", async () => {
    const { input, submit } = renderForm();

    await userEvent.type(input, "ftp://example.com");
    await userEvent.click(submit);
    await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));

    await userEvent.type(input, "x");

    expect(input).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByText(RESTING_HELP)).toBeInTheDocument();
  });
});

describe("the dashboard afterwards", () => {
  it("leaves the cached list stale, so a link made here is on it", async () => {
    // Signed in, this form is the quickest way to make a link, and the
    // dashboard caches its list for half a minute — long enough to go and
    // look at a list the new link was missing from.
    const client = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 30_000 },
        mutations: { retry: false },
      },
    });
    cachedEmptyList(client);

    const { input, submit, onShortened } = renderForm({ client });
    await userEvent.type(input, "https://example.com/from-the-homepage");
    await userEvent.click(submit);

    await waitFor(() => expect(onShortened).toHaveBeenCalled());
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true);
  });
});

describe("the alias field, visible on the homepage", () => {
  it("offers an alias beside the address", () => {
    renderForm();
    expect(screen.getByLabelText("Alias")).toBeInTheDocument();
  });

  it("says an empty alias is fine, so it does not read as a requirement", () => {
    renderForm();
    expect(document.getElementById("home-alias-help")).toHaveTextContent(
      "Leave it empty and we’ll generate one.",
    );
  });

  it("uses the alias when one is given", async () => {
    const { onShortened, input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await userEvent.type(screen.getByLabelText("Alias"), "spring");
    await userEvent.click(submit);

    await waitFor(() => expect(onShortened).toHaveBeenCalled());
    expect(onShortened.mock.calls[0][0].shortUrl).toContain("/spring");
  });

  it("reports the address and the alias together", async () => {
    const { input, submit } = renderForm();

    await userEvent.type(input, "example.com/no-scheme");
    await userEvent.type(screen.getByLabelText("Alias"), "api");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(document.getElementById("long-url-help")).toHaveTextContent(
        "full address",
      ),
    );
    expect(document.getElementById("home-alias-help")).toHaveTextContent(
      "reserved",
    );
  });
});

describe("the fields nobody needs, behind a disclosure", () => {
  it("keeps them closed so the default path is one input and one button", () => {
    renderForm();
    expect(screen.queryByLabelText(/^Stop on/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { expanded: false })).toBeInTheDocument();
  });

  it("offers a title when signed in, since only the dashboard shows one", async () => {
    renderForm();
    await userEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByLabelText(/^Title/)).toBeInTheDocument();
  });

  it("opens itself when a collapsed field is what failed", async () => {
    const { input, submit } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await userEvent.click(screen.getByRole("button", { expanded: false }));
    await userEvent.type(screen.getByLabelText(/^Stop on/), "2020-01-01");
    // Put it away again, so the failure is behind a closed disclosure.
    await userEvent.click(screen.getByRole("button", { expanded: true }));
    await userEvent.click(submit);

    await waitFor(() =>
      expect(screen.getByLabelText(/^Stop on/)).toBeInTheDocument(),
    );
    expect(document.getElementById("home-expires-help")).toHaveTextContent(
      "Pick today or a later date",
    );
  });
});

describe("where the focus goes when the hero's submit fails", () => {
  it("moves to the first field that failed", async () => {
    const { input, alias, submit } = renderForm();

    await userEvent.type(input, "http://127.0.0.1:3000");
    await userEvent.type(alias, "api");
    await userEvent.click(submit);

    await waitFor(() =>
      expect(screen.getByText(/is reserved/)).toBeInTheDocument(),
    );
    expect(document.activeElement).toBe(input);
  });

  it("leaves focus alone once the user has kept typing", async () => {
    configureMock({ latencyMs: 30 });
    const { input, alias } = renderForm();

    await userEvent.type(input, "http://127.0.0.1:300");
    // Enter from the alias field, so focus is exactly where the submit came
    // from and the identity half of the guard has nothing to say. Only the
    // contents can tell waiting from typing — the check the create form had
    // and the hero, after the helper was extracted, did not.
    await userEvent.type(alias, "api{Enter}");
    await userEvent.type(alias, "-x");

    await waitFor(() =>
      expect(screen.getByText(/Private and local/)).toBeInTheDocument(),
    );
    expect(document.activeElement).toBe(alias);
  });

  it("asks the keyboard not to capitalise or correct the alias", () => {
    const { alias } = renderForm();

    // Aliases are case-sensitive, so a phone's capitalisation does not fail —
    // it quietly makes a different link than the one asked for.
    expect(alias).toHaveAttribute("autocapitalize", "none");
    expect(alias).toHaveAttribute("autocorrect", "off");
    expect(alias).toHaveAttribute("autocomplete", "off");
    expect(alias).toHaveAttribute("spellcheck", "false");
  });
});

describe("the fields behind the disclosure", () => {
  it("names what is set once they are put away", async () => {
    const { input, toggleMore } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await toggleMore();
    await userEvent.type(screen.getByLabelText(/^Stop on/), "2030-06-15");
    await toggleMore();

    // Collapsing keeps the value — losing a title to a closed panel would be
    // worse — so an end date that shortens a link's life must be visible
    // rather than riding along unseen.
    expect(screen.getByText(/Set: stops 2030-06-15/)).toBeVisible();
  });

  it("is put away again once a link is made", async () => {
    const { input, submit, toggleMore, onShortened } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await toggleMore();
    await userEvent.type(screen.getByLabelText(/^Stop on/), "2030-06-15");
    await userEvent.click(submit);

    await waitFor(() => expect(onShortened).toHaveBeenCalled());
    // The fields are cleared, so an open panel would sit over nothing.
    expect(screen.queryByLabelText(/^Stop on/)).not.toBeInTheDocument();
  });

  it("says nothing when there is nothing to say", async () => {
    const { toggleMore } = renderForm();

    await toggleMore();
    await toggleMore();

    expect(screen.queryByText(/^Set:/)).not.toBeInTheDocument();
  });

  it("still sends what was put away, since it was never unset", async () => {
    const { input, submit, toggleMore, onShortened } = renderForm();

    await userEvent.type(input, "https://example.com/a");
    await toggleMore();
    await userEvent.type(screen.getByLabelText(/^Title/), "Summer sale");
    await userEvent.type(screen.getByLabelText(/^Stop on/), "2030-06-15");
    await toggleMore();
    await userEvent.click(submit);

    await waitFor(() => expect(onShortened).toHaveBeenCalled());
    const [created] = (await listLinks()).links;
    expect(created.title).toBe("Summer sale");
    expect(created.expiresAt).toBe(
      new Date(2030, 5, 15, 23, 59, 59, 999).toISOString(),
    );
  });
});

describe("a form with nothing in it", () => {
  it("is not sent, because the endpoint allows five a minute", async () => {
    const { submit, onShortened } = renderForm();

    await userEvent.click(submit);

    expect(
      screen.getByText("Paste the long address first."),
    ).toBeInTheDocument();
    expect(onShortened).not.toHaveBeenCalled();
    // Nothing else was entered, so there is nothing a round trip could add —
    // and offline it would answer with the generic failure instead of this.
    expect(createLink).not.toHaveBeenCalled();
  });

  it("puts the cursor in the field it is asking for", async () => {
    const { input, submit } = renderForm();

    await userEvent.click(submit);

    // `focus.ts` exists so the two forms cannot diverge here, and this path
    // was the one that still did.
    expect(document.activeElement).toBe(input);
  });
});

describe("what the form promises each visitor", () => {
  /*
   * THE THREE THINGS THE HOMEPAGE USED TO GET WRONG. `signedIn` was hardcoded
   * `false`, so a signed-in visitor was offered no Title field and told their
   * link would expire in thirty days — while the route stamped their id and no
   * expiry, so the LINK was right and only the form misdescribed it.
   *
   * Asserted from both sides, because a test of one state passes against a
   * constant.
   */
  it("offers a title and no ceiling to someone signed in", async () => {
    const { toggleMore } = renderForm({ signedIn: true });

    /*
     * `findBy`, not `getBy`: the label STREAMS. It sits in its own Suspense
     * boundary whose fallback is the signed-out wording, so the signed-in
     * reading arrives a tick later — which is the behaviour, not a delay to
     * work around. A synchronous query here asserts the fallback.
     */
    expect(
      await screen.findByRole("button", {
        name: "Add a title or an end date",
      }),
    ).toBeInTheDocument();

    await toggleMore();

    expect(screen.getByLabelText(/^Title/)).toBeInTheDocument();
    expect(screen.getByText("Leave empty and it never stops.")).toBeVisible();
  });

  it("offers no title and names the ceiling to a stranger", async () => {
    const { toggleMore } = renderForm({ signedIn: false });

    expect(
      screen.getByRole("button", { name: "Add an end date" }),
    ).toBeInTheDocument();

    await toggleMore();

    expect(screen.queryByLabelText(/^Title/)).not.toBeInTheDocument();
    // `Stop on` is still offered — anyone can set an expiry, signed in or not
    // (§7); what a stranger cannot do is exceed the ceiling. Folded in from a
    // near-duplicate test that this one otherwise covered entirely.
    expect(screen.getByLabelText(/^Stop on/)).toBeInTheDocument();
    expect(
      screen.getByText(
        "30 days at most without an account, which is also what an empty field gives you.",
      ),
    ).toBeVisible();
  });
});

describe("the session arriving after the form", () => {
  it("KEEPS WHAT WAS TYPED when the session resolves", async () => {
    /*
     * THE FINDING THIS TEST EXISTS FOR, and the claim I made that was wrong.
     *
     * The first version of this feature put the whole hero behind a
     * `<Suspense>` whose fallback was a signed-out copy of itself. I told
     * Boyan typed input would survive "because only a prop changes". A review
     * showed otherwise: a fallback and the content replacing it are different
     * trees, so React remounted the form and discarded everything in it — and
     * the signed-out form ships in the prerendered shell, so it is typeable
     * before the swap.
     *
     * The session now resolves into state instead, so the form mounts once.
     * This types into the URL field while the session is still pending and
     * asserts the value is still there after it lands.
     */
    let resolve: (value: boolean) => void = () => {};
    const pending = new Promise<boolean>((r) => {
      resolve = r;
    });

    const onShortened = vi.fn();
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        <ShortenForm onShortened={onShortened} signedIn={pending} />
      </QueryClientProvider>,
    );

    // The signed-out reading is on screen, which is correct while unknown.
    expect(
      screen.getByRole("button", { name: "Add an end date" }),
    ).toBeInTheDocument();

    const input = screen.getByLabelText("Long link");
    await userEvent.type(input, "https://example.com/typed-before-session");

    // Now the session lands.
    resolve(true);
    expect(
      await screen.findByRole("button", { name: "Add a title or an end date" }),
    ).toBeInTheDocument();

    // THE ASSERTION: the value survived. Under the Suspense version this was
    // an empty string.
    expect(input).toHaveValue("https://example.com/typed-before-session");
    // And it is the same element, not a replacement holding the same text.
    expect(screen.getByLabelText("Long link")).toBe(input);
  });
});

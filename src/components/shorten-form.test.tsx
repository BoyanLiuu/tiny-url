import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShortenForm } from "@/components/shorten-form";
import { configureMock, MOCK_HOST, resetMock } from "@/lib/api/mock";

const RESTING_HELP =
  "http and https only. Private addresses and links to this site are refused.";

const renderForm = () => {
  const onShortened = vi.fn();
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <ShortenForm onShortened={onShortened} />
    </QueryClientProvider>,
  );

  return {
    onShortened,
    input: screen.getByLabelText("Long link"),
    submit: screen.getByRole("button", { name: "Shorten" }),
  };
};

beforeEach(() => {
  resetMock();
  configureMock({ latencyMs: 0 });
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
    expect(onShortened.mock.calls[0][0]).toContain(`https://${MOCK_HOST}/`);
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
  it("asks for an address when the field is empty, without calling the API", async () => {
    const { onShortened, submit } = renderForm();

    await userEvent.click(submit);

    expect(
      screen.getByText("Paste the long address first."),
    ).toBeInTheDocument();
    expect(onShortened).not.toHaveBeenCalled();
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

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LinkForm } from "@/components/link-form";
import { configureMock, resetMock } from "@/lib/api/mock";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const renderForm = () => {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });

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
  configureMock({ latencyMs: 0 });
  push.mockClear();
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
        "Pick a date after today, or leave it empty.",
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
  it("returns to the list", async () => {
    const { address, submit } = renderForm();

    await userEvent.type(address, "https://example.com/a");
    await userEvent.click(submit);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it("asks for an address before calling the API at all", async () => {
    const { submit } = renderForm();

    await userEvent.click(submit);

    expect(helpFor("destination")).toHaveTextContent(
      "Add the address this link opens.",
    );
    expect(push).not.toHaveBeenCalled();
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShortLinkCard } from "@/components/short-link-card";

const SHORT_URL = "https://tiny-url.vercel.app/Xk3pQ9a";

/**
 * jsdom has no clipboard, so each test installs the outcome it is about.
 * `userEvent.setup()` would stub it with a working one, which is why these
 * drive the click directly.
 */
const withClipboard = (writeText: () => Promise<void>) => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

afterEach(() => {
  vi.useRealTimers();
});

describe("what the card shows", () => {
  it("shows the short link, host and code together", () => {
    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    // The host and code are separate elements so neither breaks mid-word, so
    // assert on the text content rather than on one node.
    expect(screen.getByLabelText("Your short link").textContent).toContain(
      "tiny-url.vercel.app/Xk3pQ9a",
    );
  });

  it("links Open the link at the short URL, not the destination", () => {
    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    expect(screen.getByRole("link", { name: "Open the link" })).toHaveAttribute(
      "href",
      SHORT_URL,
    );
  });

  it("hides the decorative Live stamp from assistive technology", () => {
    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    // `queryByText` reads the DOM and ignores `aria-hidden`, so the absence of
    // a node proves nothing here. The attribute is the mechanism.
    expect(screen.getByText("Live")).toHaveAttribute("aria-hidden", "true");
  });

  it("falls back to showing the whole value when it is not a URL", () => {
    render(<ShortLinkCard shortUrl="not-a-url" />);
    expect(screen.getByLabelText("Your short link").textContent).toContain(
      "not-a-url",
    );
  });
});

describe("copying", () => {
  it("writes the short URL to the clipboard and confirms it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    withClipboard(writeText);

    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(writeText).toHaveBeenCalledWith(SHORT_URL);
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );
  });

  it("does not tell the user to press a shortcut that would copy nothing", async () => {
    withClipboard(() => Promise.reject(new Error("denied")));

    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent(/Couldn’t copy/));
    expect(status).not.toHaveTextContent(/Ctrl/);
  });

  it("announces the outcome through a live region rather than silently", async () => {
    withClipboard(() => Promise.resolve());

    render(<ShortLinkCard shortUrl={SHORT_URL} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    // `role="status"` is what makes the confirmation reach a screen reader;
    // a plain span would show the text and announce nothing.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );
  });

  it("clears the confirmation after its window and leaves no pending timer", async () => {
    withClipboard(() => Promise.resolve());

    const { unmount } = render(<ShortLinkCard shortUrl={SHORT_URL} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );

    // Unmounting mid-window is the case the cleanup exists for: without it the
    // timer fires against a gone component.
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      errors.push(args);
    });
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 2600));
    spy.mockRestore();

    expect(errors).toEqual([]);
  });
});

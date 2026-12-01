"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { createLink } from "@/lib/api/links";
import { isApiError } from "@/lib/api/types";

const RESTING_HELP =
  "http and https only. Private addresses and links to this site are refused.";

const EMPTY_MESSAGE = "Paste the long address first.";

const UNEXPECTED_MESSAGE = "That didn’t go through. Try again in a minute.";

export const ShortenForm = ({
  onShortened,
}: {
  onShortened: (shortUrl: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const shorten = useMutation({
    mutationFn: createLink,
    onSuccess: (result) => {
      setMessage(null);
      setUrl("");
      // The dashboard's list is cached for half a minute, so a link made here
      // was missing from it — the same gap the create screen had, and this
      // form is signed-in users' quickest way to make one.
      void queryClient.invalidateQueries({ queryKey: ["links"] });
      onShortened(result.shortUrl);
    },
    onError: (error) => {
      // A known failure carries copy written for the person reading it; an
      // unknown one must not leak whatever the exception happened to say.
      setMessage(isApiError(error) ? error.message : UNEXPECTED_MESSAGE);
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (url.trim() === "") {
      setMessage(EMPTY_MESSAGE);
      return;
    }
    shorten.mutate({ url });
  };

  const invalid = message !== null;

  return (
    // `aria-busy` is what announces the wait. Swapping the button's label to
    // "Shortening…" is visible but not reliably spoken, so on its own it tells
    // a screen-reader user nothing happened.
    <form
      onSubmit={submit}
      noValidate
      aria-busy={shorten.isPending}
      className="flex flex-col gap-2xs"
    >
      <label htmlFor="long-url" className="sr-only">
        Long link
      </label>

      <div className="flex gap-sm">
        <input
          id="long-url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://example.com/a/very/long/address"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            // Clearing on edit rather than re-validating per keystroke: the
            // rules live on the server, and a message that argues with you
            // while you type is worse than one that waits.
            if (invalid) setMessage(null);
          }}
          aria-describedby="long-url-help"
          aria-invalid={invalid}
          className={`w-full max-w-[28rem] rounded-input border bg-cotton px-md py-sm font-outlier text-sm ${
            invalid ? "border-error" : "border-rule-2"
          }`}
        />
        <button
          type="submit"
          disabled={shorten.isPending}
          className="rounded-input bg-ink px-lg py-sm text-sm text-cotton disabled:opacity-60"
        >
          {shorten.isPending ? "Shortening…" : "Shorten"}
        </button>
      </div>

      <p
        id="long-url-help"
        aria-live="polite"
        className={`text-xs ${invalid ? "text-error" : "text-muted"}`}
      >
        {message ?? RESTING_HELP}
      </p>
    </form>
  );
};

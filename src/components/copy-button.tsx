"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

const COPY_FEEDBACK_MS = 2500;

const COPY_FAILED = "Copy did not work here. Select the address and copy it.";

/**
 * The copy control, shared by the links table and the detail card — the
 * detail card had its own, a `void navigator.clipboard?.writeText(...)` that
 * answered nothing and swallowed every failure, which is the third time that
 * exact line has been written in this project.
 *
 * A copy with no answer is indistinguishable from a copy that did not happen,
 * and this one can genuinely not happen: the Clipboard API needs a secure
 * context and the permission, so it is absent over plain http and can reject.
 * The design says "Copied" in a live region and falls back to telling you to
 * select the address yourself, which is the only instruction that still works
 * when the API is missing.
 */
export const CopyButton = ({
  shortUrl,
  name,
}: {
  shortUrl: string;
  name: string;
}) => {
  // Each answer is its own object, so clicking copy again while the last
  // "Copied" is still showing starts the two and a half seconds over. Holding
  // the state as a bare string, a second identical answer changed nothing and
  // the message went away on the first click's timer.
  const [answer, setAnswer] = useState<{ result: "copied" | "failed" } | null>(
    null,
  );
  const result = answer?.result;

  useEffect(() => {
    if (answer === null) return;
    const timer = setTimeout(() => setAnswer(null), COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [answer]);

  const copy = () => {
    // Everything here is guarded, because every part of it is optional in
    // some browser: `clipboard` is absent outside a secure context,
    // `writeText` can be missing where `clipboard` is not, the call can throw
    // on the spot, and the promise can reject. All five land on the same
    // message, since the user's move is the same one in each case.
    try {
      const written = navigator.clipboard?.writeText(shortUrl);
      if (written === undefined) {
        setAnswer({ result: "failed" });
        return;
      }
      written.then(
        () => setAnswer({ result: "copied" }),
        () => setAnswer({ result: "failed" }),
      );
    } catch {
      setAnswer({ result: "failed" });
    }
  };

  return (
    <span className="flex flex-col items-end gap-3xs">
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy the link for ${name}`}
        className="grid place-items-center rounded-input border border-rule-2 p-2xs"
      >
        {result === "copied" ? (
          <Check aria-hidden="true" className="size-[14px]" />
        ) : (
          <Copy aria-hidden="true" className="size-[14px]" />
        )}
      </button>

      {/*
       * Success is announced and shown as the tick on the button, so it stays
       * in the live region only. A failure has no icon to carry it and is the
       * case where the user has to do something, so it is on screen too.
       */}
      <span
        role="status"
        className={
          result === "failed"
            ? "max-w-[14rem] text-right text-xs text-error"
            : "sr-only"
        }
      >
        {result === "copied"
          ? "Copied"
          : result === "failed"
            ? COPY_FAILED
            : ""}
      </span>
    </span>
  );
};

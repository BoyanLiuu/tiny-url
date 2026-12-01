"use client";

import { useEffect, useRef, useState } from "react";

import { MOCK_HOST } from "@/lib/api/mock";
import type { Link } from "@/lib/api/types";

/**
 * Delete is a hard delete, so this dialog is load-bearing rather than polite:
 * the row goes, its clicks cascade, and the alias frees up for anyone to claim
 * again. §3 spells out the consequence — the short URL then reads as never
 * having existed, a 404 rather than the 410 an inactive link returns.
 *
 * The alias has to be typed to arm the button, which is the design file's own
 * gate. It is here because the row's three actions sit next to each other at
 * icon size, so the cost of hitting the wrong one is a mis-click away, and
 * nothing downstream can undo it.
 *
 * The native `<dialog>` is used for its modal behaviour: focus is trapped, the
 * page behind it is inert, and Escape closes it without any of that being
 * written here.
 */
export const DeleteLinkDialog = ({
  link,
  pending,
  failed,
  onConfirm,
  onCancel,
}: {
  link: Link | null;
  pending: boolean;
  failed: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState("");
  const [lastId, setLastId] = useState<string | null>(null);

  // The typed alias belongs to one link. Cleared during render rather than in
  // an effect, so a second dialog never paints with the first one's input.
  const id = link?.id ?? null;
  if (id !== lastId) {
    setLastId(id);
    setConfirmation("");
  }

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;

    if (link !== null && !element.open) element.showModal();
    if (link === null && element.open) element.close();
  }, [link]);

  const armed = link !== null && confirmation === link.slug;

  return (
    <dialog
      ref={dialog}
      // Escape has to run the same cancel path as the button, or the parent's
      // state and the dialog's disagree about whether it is open. It does not
      // close it mid-delete: the request is already gone and cannot be
      // recalled, so a dialog that vanished on Escape would have read as
      // "kept" while the row was being deleted anyway.
      //
      // Escape is the only way in — a native modal has no light dismiss
      // without `closedby="any"`, so clicking the backdrop does nothing.
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      aria-labelledby="delete-title"
      className="m-auto w-[min(92vw,30rem)] rounded-stock bg-cotton p-xl shadow-stock backdrop:bg-ink/20"
    >
      {link !== null && (
        <div className="flex flex-col gap-md">
          <h2 id="delete-title" className="text-section">
            Delete this link?
          </h2>

          <p className="font-outlier text-sm break-all">
            {MOCK_HOST}/{link.slug}
          </p>

          <p className="text-sm text-muted">
            Its clicks go with it, and the address stops working — it will read
            as though it never existed. The alias becomes free for anyone to
            claim again. This cannot be undone.
          </p>

          <p className="text-sm text-muted">
            To stop the link without losing anything, switch it off instead.
          </p>

          <div className="flex flex-col gap-2xs">
            <label htmlFor="delete-confirmation" className="text-sm">
              Type the alias, the part after {MOCK_HOST}/, to confirm
            </label>
            {/*
             * The check is exact, and aliases differ by case — `§4`'s codes
             * are base62. A phone keyboard capitalises the first letter by
             * default, so without these a lowercase alias like `launch` could
             * not be typed at all and delete was impossible on mobile.
             */}
            <input
              id="delete-confirmation"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className="rounded-input border border-rule-2 bg-paper px-sm py-xs font-outlier text-sm"
            />
          </div>

          {failed && (
            <p className="text-sm text-error" role="alert">
              That didn’t delete — nothing has changed. The link is still here,
              and so are its clicks. Try again.
            </p>
          )}

          <div className="flex justify-end gap-sm">
            <button
              type="button"
              onClick={onCancel}
              disabled={pending}
              className="rounded-input border border-rule-2 bg-paper px-md py-xs text-sm disabled:opacity-60"
            >
              Keep it
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={pending || !armed}
              className="rounded-input bg-error px-md py-xs text-sm text-cotton disabled:opacity-60"
            >
              {pending ? "Deleting…" : "Delete for good"}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
};

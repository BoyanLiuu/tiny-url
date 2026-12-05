"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { DeleteLinkDialog } from "@/components/delete-link-dialog";
import { fieldClassName, FormField } from "@/components/form-field";
import { deleteLink, updateLink } from "@/lib/api/links";
import { shortHost } from "@/lib/links/short-host";
import {
  isApiError,
  isValidationError,
  type Link,
  type LinkField,
  TITLE_MAX_LENGTH,
  type UpdateLinkInput,
} from "@/lib/api/types";
import { focusFirstFailure } from "@/lib/links/focus";
import {
  dateInputFromInstant,
  instantFromDateInput,
} from "@/lib/links/validate";

type Errors = Partial<Record<LinkField | "form", string>>;

const CONTROL_FOR_FIELD: Record<LinkField, string> = {
  url: "edit-destination",
  title: "edit-title",
  // The alias is not editable here, so a failure on it has nowhere to land —
  // it cannot be reached, and pointing at the field that shows it would send
  // focus to text nobody can change.
  slug: "edit-destination",
  expiresAt: "edit-expires",
};

const FIELD_ORDER: readonly LinkField[] = ["url", "title", "expiresAt", "slug"];

/**
 * The edit screen's form. The design draws this as the create screen with a
 * different title and a danger zone, so it shares `FormField`, the focus guard
 * and the date conversion — but not the create form itself: the field sets
 * differ, and a `mode` flag through two hundred lines buys less than it costs.
 *
 * What differs, and why:
 *
 *  - **The short address is shown, not offered.** §7's `PATCH` takes no slug,
 *    and §3 is why: the address is the one thing a link cannot take back once
 *    it is shared. A disabled input would read as something that ought to work,
 *    so it is text.
 *  - **"Link is live" appears here**, as the design has it. It is the owner's
 *    reversible off switch, which only means anything on a link that exists —
 *    the create screen leaves it out for that reason.
 *  - **Deleting lives at the bottom**, behind the same dialog the list uses,
 *    because it is the same irreversible act.
 */
export const EditLinkForm = ({ link }: { link: Link }) => {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [url, setUrl] = useState(link.destinationUrl);
  const [title, setTitle] = useState(link.title ?? "");
  const [expiresAt, setExpiresAt] = useState(
    dateInputFromInstant(link.expiresAt),
  );
  const [isActive, setIsActive] = useState(link.isActive);
  const [errors, setErrors] = useState<Errors>({});
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const focusAtSubmit = useRef<Element | null>(null);

  const payload = (): UpdateLinkInput => ({
    destinationUrl: url,
    title: title.trim() === "" ? null : title,
    isActive,
    // An untouched field sends back the instant it was filled *from*, not a
    // fresh conversion of the day it shows. A day has no time of day, so
    // converting it again moved a stored expiry of 09:00 to 23:59:59.999 —
    // and for a link that expired earlier today that rewrite lands in the
    // future, reviving something dead until midnight.
    expiresAt:
      expiresAt === ""
        ? null
        : expiresAt === dateInputFromInstant(link.expiresAt)
          ? link.expiresAt
          : instantFromDateInput(expiresAt),
  });

  /** Everything this link is named by, so a stale list cannot outlive a save. */
  const forget = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["links"] }),
      queryClient.invalidateQueries({ queryKey: ["link", link.id] }),
      queryClient.invalidateQueries({ queryKey: ["stats", link.id] }),
    ]);

  const save = useMutation({
    mutationFn: (input: UpdateLinkInput) => updateLink(link.id, input),
    onSuccess: async () => {
      await forget();
      router.push(`/dashboard/${link.id}`);
    },
    onError: (error, variables) => {
      if (isValidationError(error)) {
        const reported: Errors = Object.fromEntries(
          error.issues.map((issue) => [issue.field, issue.message]),
        );
        setErrors(reported);
        focusFirstFailure({
          errors: reported,
          focusAtSubmit: focusAtSubmit.current,
          submitted: variables,
          current: payload(),
          controlForField: CONTROL_FOR_FIELD,
          fieldOrder: FIELD_ORDER,
        });
        return;
      }

      setErrors({
        form: isApiError(error)
          ? error.message
          : "That didn’t save. Try again in a minute.",
      });
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteLink(link.id),
    onSuccess: () => {
      setConfirmingDelete(false);

      // Dropped, not invalidated. This link's queries are not stale now — they
      // are wrong, and invalidating an *active* one refetches a 404 three
      // times over before giving up. The navigation was waiting on that: seven
      // seconds between confirming and arriving, with "That link is not here"
      // on screen for most of it.
      queryClient.removeQueries({ queryKey: ["link", link.id] });
      queryClient.removeQueries({ queryKey: ["stats", link.id] });

      // Back to the list, not to the link: it is not there any more.
      router.push("/dashboard");
      void queryClient.invalidateQueries({ queryKey: ["links"] });
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    focusAtSubmit.current = document.activeElement;

    if (url.trim() === "") {
      const reported = { url: "A link has to point somewhere." };
      setErrors(reported);
      focusFirstFailure({
        errors: reported,
        focusAtSubmit: focusAtSubmit.current,
        submitted: payload(),
        current: payload(),
        controlForField: CONTROL_FOR_FIELD,
        fieldOrder: FIELD_ORDER,
      });
      return;
    }

    setErrors({});
    save.mutate(payload());
  };

  const clear = (field: LinkField) =>
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));

  return (
    <>
      <form onSubmit={submit} noValidate aria-busy={save.isPending}>
        <section className="flex flex-col gap-lg border-b border-rule pb-xl">
          <h2 className="text-section">Where it goes</h2>

          <FormField
            id="edit-destination"
            label="Long address"
            hint="http or https. The short address stays the same."
            error={errors.url}
          >
            <input
              id="edit-destination"
              type="url"
              inputMode="url"
              autoComplete="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                clear("url");
              }}
              aria-describedby="edit-destination-help"
              aria-invalid={errors.url !== undefined}
              className={`${fieldClassName(errors.url !== undefined)} font-outlier`}
            />
          </FormField>

          <FormField
            id="edit-title"
            label="Title"
            optional
            hint="Only you see it, in your list of links."
            error={errors.title}
          >
            <input
              id="edit-title"
              type="text"
              maxLength={TITLE_MAX_LENGTH}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                clear("title");
              }}
              aria-describedby="edit-title-help"
              aria-invalid={errors.title !== undefined}
              className={fieldClassName(errors.title !== undefined)}
            />
          </FormField>
        </section>

        <section className="flex flex-col gap-lg border-b border-rule py-xl">
          <h2 className="text-section">The short address</h2>

          <div className="flex flex-col gap-2xs">
            <span className="text-sm">Short address</span>
            <p className="font-outlier text-sm break-all">
              {shortHost()}/{link.slug}
            </p>
            <p className="text-xs text-muted">
              This cannot change. Anyone who already has it would be left with
              an address that goes nowhere — delete the link instead, and the
              alias is free to claim again.
            </p>
          </div>
        </section>

        <section className="flex flex-col gap-lg border-b border-rule py-xl">
          <h2 className="text-section">When it stops</h2>

          <FormField
            id="edit-expires"
            label="Stop on"
            optional
            hint="Leave empty and it never stops."
            error={errors.expiresAt}
          >
            <input
              id="edit-expires"
              type="date"
              value={expiresAt}
              onChange={(event) => {
                setExpiresAt(event.target.value);
                clear("expiresAt");
              }}
              aria-describedby="edit-expires-help"
              aria-invalid={errors.expiresAt !== undefined}
              className={`${fieldClassName(errors.expiresAt !== undefined)} max-w-[16rem]`}
            />
          </FormField>

          {/*
           * A checkbox rather than the design's switch: a switch is a checkbox
           * wearing a costume, and the costume is what carries the risk of
           * getting the semantics wrong.
           */}
          <div className="flex flex-col gap-2xs">
            <label htmlFor="edit-active" className="flex items-center gap-xs">
              <input
                id="edit-active"
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
                // The browser's own accent is a blue nothing else here uses.
                className="size-4 accent-ink"
              />
              <span className="text-sm">Link is live</span>
            </label>
            <p className="text-xs text-muted">
              Turn it off to pause the link without losing its clicks. Visitors
              see the page that says it has ended.
            </p>
          </div>
        </section>

        {errors.form !== undefined && (
          <p role="alert" className="pt-md text-sm text-error">
            {errors.form}
          </p>
        )}

        <div className="flex items-center gap-sm pt-xl">
          <button type="submit" disabled={save.isPending} className="btn-ink">
            {save.isPending ? "Saving…" : "Save changes"}
          </button>
          <NextLink
            href={`/dashboard/${link.id}`}
            className="btn-card no-underline"
          >
            Cancel
          </NextLink>
        </div>
      </form>

      <section
        aria-labelledby="danger-heading"
        className="mt-2xl flex flex-col items-start gap-sm rounded-stock border border-error/40 bg-paper-2 p-lg"
      >
        <h2 id="danger-heading" className="text-title">
          Delete this link
        </h2>
        <p className="max-w-[60ch] text-sm text-muted">
          Deleting removes the short address and its clicks for good. Anyone who
          opens it afterwards sees the not-found page, as though it had never
          existed. To stop the link without losing anything, switch it off
          above.
        </p>
        <button
          type="button"
          onClick={() => {
            remove.reset();
            setConfirmingDelete(true);
          }}
          // The design's danger grade: a card of stock with error-coloured
          // type. The error *border* this had is dropped — the box around it
          // already carries one, and two is the panel shouting twice.
          className="btn-sm btn-danger btn-card"
        >
          Delete link
        </button>
      </section>

      <DeleteLinkDialog
        link={confirmingDelete ? link : null}
        pending={remove.isPending}
        failed={remove.isError}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmingDelete(false)}
      />
    </>
  );
};

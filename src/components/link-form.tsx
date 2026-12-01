"use client";

import { useMutation } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { fieldClassName, FormField } from "@/components/form-field";
import { createLink } from "@/lib/api/links";
import { MOCK_HOST } from "@/lib/api/mock";
import {
  isApiError,
  isValidationError,
  type LinkField,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";

/**
 * The create form. The design draws this screen serving both create and edit —
 * its title switches between "New link" and "Link settings" — so the fields
 * are kept separable for when the edit route lands.
 *
 * Two of the design's controls are deliberately absent:
 *
 *  - **Stop after**, a click limit. Cut with `max_clicks`, which is what keeps
 *    the click count off the redirect's hot path.
 *  - **Link is live**, the pause toggle. It is meaningful when editing an
 *    existing link and meaningless here: `POST /api/links` has no `isActive`,
 *    and a link created already paused is a thing nobody wants.
 */

/** The form's own view of what went wrong, keyed as the issues are. */
type Errors = Partial<Record<LinkField | "form", string>>;

export const LinkForm = () => {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  const create = useMutation({
    mutationFn: createLink,
    onSuccess: () => router.push("/dashboard"),
    onError: (error) => {
      // Every field failure from one submit, so a bad address and a reserved
      // alias are both reported rather than found one resubmit apart.
      if (isValidationError(error)) {
        setErrors(
          Object.fromEntries(
            error.issues.map((issue) => [issue.field, issue.message]),
          ),
        );
        return;
      }

      // Rate limiting, an unreachable server: real failures that belong to no
      // field, and would be reported nowhere if they were not hoisted here.
      setErrors({
        form: isApiError(error)
          ? error.message
          : "That didn’t go through. Try again in a minute.",
      });
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    if (url.trim() === "") {
      setErrors({ url: "Add the address this link opens." });
      return;
    }

    setErrors({});
    create.mutate({
      url,
      title: title.trim() === "" ? null : title,
      slug: slug.trim() === "" ? undefined : slug.trim(),
      expiresAt: expiresAt === "" ? null : expiresAt,
    });
  };

  // Editing a field clears only its own message, so a second error elsewhere
  // stays visible while you fix the first.
  const clear = (field: LinkField) =>
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));

  return (
    <form onSubmit={submit} noValidate aria-busy={create.isPending}>
      <section className="flex flex-col gap-lg border-b border-rule pb-xl">
        <h2 className="text-section">Where it goes</h2>

        <FormField
          id="destination"
          label="Long address"
          hint="http or https. You can change this later; the short address stays the same."
          error={errors.url}
        >
          <input
            id="destination"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              clear("url");
            }}
            aria-describedby="destination-help"
            aria-invalid={errors.url !== undefined}
            className={`${fieldClassName(errors.url !== undefined)} font-outlier`}
          />
        </FormField>

        <FormField
          id="title"
          label="Title"
          optional
          hint="Only you see it, in your list of links."
          error={errors.title}
        >
          <input
            id="title"
            type="text"
            maxLength={TITLE_MAX_LENGTH}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              clear("title");
            }}
            aria-describedby="title-help"
            aria-invalid={errors.title !== undefined}
            className={fieldClassName(errors.title !== undefined)}
          />
        </FormField>
      </section>

      <section className="flex flex-col gap-lg border-b border-rule py-xl">
        <h2 className="text-section">The short address</h2>

        <FormField
          id="alias"
          label="Alias"
          optional
          hint="3 to 32 letters, numbers, hyphens or underscores. Leave it empty for a random six-character one."
          error={errors.slug}
        >
          {/* The host is shown as a prefix so the field reads as the end of a
              link rather than another thing to paste. */}
          <div
            className={`flex overflow-hidden rounded-input border ${
              errors.slug === undefined ? "border-rule-2" : "border-error"
            }`}
          >
            {/* Non-breaking: the host contains a hyphen, and left to wrap it
                splits as "tiny-" / "url.vercel.app/" — the same break that
                had to be stopped on the hero card. */}
            <span className="border-r border-rule-2 bg-paper-2 px-md py-sm font-outlier text-sm whitespace-nowrap text-muted">
              {MOCK_HOST}/
            </span>
            <input
              id="alias"
              type="text"
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                clear("slug");
              }}
              aria-describedby="alias-help"
              aria-invalid={errors.slug !== undefined}
              className="w-full bg-cotton px-md py-sm font-outlier text-sm"
            />
          </div>
        </FormField>
      </section>

      <section className="flex flex-col gap-lg py-xl">
        <h2 className="text-section">When it stops</h2>

        <FormField
          id="expires"
          label="Stop on"
          hint="Leave empty and it never stops."
          error={errors.expiresAt}
        >
          <input
            id="expires"
            type="date"
            value={expiresAt}
            onChange={(event) => {
              setExpiresAt(event.target.value);
              clear("expiresAt");
            }}
            aria-describedby="expires-help"
            aria-invalid={errors.expiresAt !== undefined}
            className={`${fieldClassName(errors.expiresAt !== undefined)} max-w-[16rem]`}
          />
        </FormField>
      </section>

      {errors.form !== undefined && (
        <p role="alert" className="pb-md text-sm text-error">
          {errors.form}
        </p>
      )}

      <div className="flex items-center gap-sm border-t border-rule pt-xl">
        <button
          type="submit"
          disabled={create.isPending}
          className="rounded-input bg-ink px-lg py-sm text-sm text-cotton disabled:opacity-60"
        >
          {create.isPending ? "Creating…" : "Create link"}
        </button>
        <NextLink
          href="/dashboard"
          className="rounded-input border border-rule-2 bg-cotton px-lg py-sm text-sm no-underline"
        >
          Cancel
        </NextLink>
      </div>
    </form>
  );
};

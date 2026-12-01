"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { fieldClassName, FormField } from "@/components/form-field";
import { createLink } from "@/lib/api/links";
import { MOCK_HOST } from "@/lib/api/mock";
import {
  type CreateLinkInput,
  isApiError,
  isValidationError,
  type LinkField,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";
import { instantFromDateInput } from "@/lib/links/validate";

/** The form's own view of what went wrong, keyed as the issues are. */
type Errors = Partial<Record<LinkField | "form", string>>;

/**
 * Which control carries each field, and the order the form reads in. Used to
 * move focus to the first thing that failed — with every failure reported at
 * once, the first of them can be above the fold or below it, and a submit that
 * silently leaves focus on the button reads as a submit that did nothing.
 */
const CONTROL_FOR_FIELD: Record<LinkField, string> = {
  url: "destination",
  title: "title",
  slug: "alias",
  expiresAt: "expires",
};

const FIELD_ORDER: LinkField[] = ["url", "title", "slug", "expiresAt"];

/**
 * Moves focus to the first field that failed, unless the user has moved it
 * themselves since submitting — the answer arrives a few hundred milliseconds
 * later, and taking the cursor out of a field being typed into sends the next
 * keystrokes somewhere nobody is looking.
 *
 * "Moved it themselves" means focus is somewhere real and somewhere else.
 * Both halves are needed, and each covers a browser the other misses:
 *
 *  - macOS Safari and Firefox do not focus a button when it is clicked, and
 *    Enter-to-submit never does, so focus is still in a field and testing
 *    "is an input focused" skipped the move every time.
 *  - Chrome does focus it — and then the button is disabled for the length of
 *    the request, which blurs it to `<body>`, so comparing against where
 *    focus was at submit skipped the move every time instead.
 *
 * jsdom focuses buttons like Chrome but does not blur on disable, so it
 * reproduces neither by itself; the test for the second case stands in for it
 * by blurring deliberately.
 */
const focusFirstFailure = (errors: Errors, focusAtSubmit: Element | null) => {
  const active = document.activeElement;
  const nobodyHasFocus = active === null || active === document.body;
  if (!nobodyHasFocus && active !== focusAtSubmit) return;

  const field = FIELD_ORDER.find((name) => errors[name] !== undefined);
  if (field === undefined) return;
  document.getElementById(CONTROL_FOR_FIELD[field])?.focus();
};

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
export const LinkForm = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  // Where the cursor was when the submit went out, so a late answer can tell
  // "still waiting" from "the user has moved on".
  const focusAtSubmit = useRef<Element | null>(null);

  const create = useMutation({
    mutationFn: createLink,
    onSuccess: () => {
      // The list is cached, and `staleTime` keeps it that way for half a
      // minute — long enough that arriving back at the dashboard showed the
      // links from before this one, with a count to match. Not awaited: the
      // query is not mounted here, so marking it stale is all that is needed,
      // and the fetch belongs to the screen being navigated to.
      void queryClient.invalidateQueries({ queryKey: ["links"] });
      router.push("/dashboard");
    },
    onError: (error, variables) => {
      // Every field failure from one submit, so a bad address and a reserved
      // alias are both reported rather than found one resubmit apart.
      if (isValidationError(error)) {
        const reported: Errors = Object.fromEntries(
          error.issues.map((issue) => [issue.field, issue.message]),
        );

        // An empty field is not a wrong one. The validator can only say the
        // address does not parse, which is true and unhelpful when there is
        // nothing there — and going through it anyway is what lets the alias
        // and the date be reported in the same breath.
        if (variables.url.trim() === "" && reported.url !== undefined) {
          reported.url = "Add the address this link opens.";
        }

        setErrors(reported);
        if (!typedSince(variables)) {
          focusFirstFailure(reported, focusAtSubmit.current);
        }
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

  const payload = () => ({
    url,
    title: title.trim() === "" ? null : title,
    slug: slug.trim() === "" ? undefined : slug.trim(),
    // The browser is the only side that knows which day was meant.
    expiresAt: expiresAt === "" ? null : instantFromDateInput(expiresAt),
  });

  /**
   * Whether a field changed since the submit this answer belongs to. The
   * cursor can sit in the field it was submitted from and still be in use, so
   * where focus is cannot tell waiting from typing — only the content can.
   */
  const typedSince = (submitted: CreateLinkInput) =>
    JSON.stringify(payload()) !== JSON.stringify(submitted);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    focusAtSubmit.current = document.activeElement;

    // An empty address goes to the validator with everything else rather than
    // short-circuiting here. It costs a round trip on a form submitted blank,
    // and it buys the contract this screen is built on: one submit reports
    // every failure, including the ones an early return never reached.
    setErrors({});
    create.mutate(payload());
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
            placeholder="https://example.com/a/very/long/address"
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
          {/*
           * The host is shown as a prefix so the field reads as the end of a
           * link rather than another thing to paste.
           *
           * The border belongs to the two parts and not to a wrapper around
           * them, which is how `app.css` builds its own `.affix`. A wrapper
           * carrying the border needs `overflow-hidden` to keep its corners,
           * and that clipped the input's focus ring — 2px at a 2px offset, so
           * all of it — leaving this the one field on the page where keyboard
           * focus was invisible.
           */}
          <div className="flex min-w-0">
            {/* Non-breaking: the host contains a hyphen, and left to wrap it
                splits as "tiny-" / "url.vercel.app/" — the same break that
                had to be stopped on the hero card. */}
            <span
              className={`rounded-l-input border border-r-0 bg-paper-2 px-md py-sm font-outlier text-sm whitespace-nowrap text-muted ${
                errors.slug === undefined ? "border-rule-2" : "border-error"
              }`}
            >
              {MOCK_HOST}/
            </span>
            {/*
             * Aliases are case-sensitive — §4's codes are base62 — so a phone
             * capitalising the first letter does not fail, it quietly makes a
             * different link than the one asked for.
             */}
            <input
              id="alias"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                clear("slug");
              }}
              aria-describedby="alias-help"
              aria-invalid={errors.slug !== undefined}
              className={`w-full rounded-r-input border bg-cotton px-md py-sm font-outlier text-sm ${
                errors.slug === undefined ? "border-rule-2" : "border-error"
              }`}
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

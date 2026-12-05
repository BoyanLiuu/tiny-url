"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { fieldClassName, FormField } from "@/components/form-field";
import { useAuth } from "@clerk/nextjs";

import { createLink } from "@/lib/api/links";
import { focusFirstFailure } from "@/lib/links/focus";
import { shortHost } from "@/lib/links/short-host";
import {
  isApiError,
  isValidationError,
  type LinkField,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";
import { instantFromDateInput } from "@/lib/links/validate";

/** The form's own view of what went wrong, keyed as the issues are. */
type Errors = Partial<Record<LinkField | "form", string>>;

/**
 * Which control carries each field, and the order the form reads in. With
 * every failure reported at once, the first of them can be above the fold or
 * below it, and a submit that silently leaves focus on the button reads as a
 * submit that did nothing. `focusFirstFailure` explains the browser cases.
 */
// Total rather than partial, so a fifth `LinkField` is a type error here
// instead of a failure that silently has nowhere to put the focus.
const CONTROL_FOR_FIELD: Record<LinkField, string> = {
  url: "destination",
  title: "title",
  slug: "alias",
  expiresAt: "expires",
};

const FIELD_ORDER: readonly LinkField[] = ["url", "title", "slug", "expiresAt"];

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
  /*
   * The real session. This form only exists inside the dashboard, which is
   * where `ClerkProvider` lives — so it can ask Clerk directly rather than
   * being handed a prop.
   *
   * `isLoaded` matters: before Clerk resolves, `isSignedIn` is undefined, and
   * reading that as "anonymous" would flash the 30-day warning at an owner
   * who does not have a ceiling. Unknown is treated as signed in here because
   * only a signed-in visitor can reach this screen at all.
   */
  const { isLoaded, isSignedIn } = useAuth();
  const signedIn = !isLoaded || isSignedIn === true;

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

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    focusAtSubmit.current = document.activeElement;

    // An empty address goes to the validator *with* everything else rather
    // than short-circuiting here: an early return never reached the alias or
    // the date, and the contract this screen is built on is that one submit
    // reports every failure. A form with nothing in it at all is the
    // exception — there is nothing else to report, and the create endpoint
    // allows five a minute.
    const nothingElseEntered =
      title.trim() === "" && slug.trim() === "" && expiresAt === "";
    if (url.trim() === "" && nothingElseEntered) {
      const reported = { url: "Add the address this link opens." };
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
              {shortHost()}/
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
          /*
           * The same source the hero reads, and for the same reason: until
           * Clerk lands, `POST /api/links` has no session to read and
           * hardcodes an ownerless link. This screen promised "it never
           * stops" while the server stored §3's 30-day ceiling and refused a
           * longer date with "Without an account…" — a form arguing with its
           * own API.
           *
           * Step 7 replaces `mockSettings` with a real session and both forms
           * start telling the truth without changing.
           */
          hint={
            signedIn
              ? "Leave empty and it never stops."
              : "30 days at most without an account, which is also what an empty field gives you."
          }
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
        <button type="submit" disabled={create.isPending} className="btn-ink">
          {create.isPending ? "Creating…" : "Create link"}
        </button>
        <NextLink href="/dashboard" className="btn-card no-underline">
          Cancel
        </NextLink>
      </div>
    </form>
  );
};

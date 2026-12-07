"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { fieldClassName, FormField } from "@/components/form-field";
import { createLink } from "@/lib/api/links";
import { focusFirstFailure } from "@/lib/links/focus";
import { shortHost } from "@/lib/links/short-host";
import { instantFromDateInput } from "@/lib/links/validate";
import type { CreateLinkResult } from "@/lib/api/types";
import {
  isApiError,
  isValidationError,
  type LinkField,
  TITLE_MAX_LENGTH,
} from "@/lib/api/types";

const URL_HELP =
  "http and https only. Private addresses and links to this site are refused.";

const ALIAS_HELP = "Leave it empty and we’ll generate one.";

const EMPTY_MESSAGE = "Paste the long address first.";

const UNEXPECTED_MESSAGE = "That didn’t go through. Try again in a minute.";

type Errors = Partial<Record<LinkField | "form", string>>;

/**
 * The controls behind each field, and the order the hero reads in. Two of them
 * sit inside the disclosure, which is why a failure there opens it before
 * focus is moved — focusing a control that is not rendered does nothing.
 */
const CONTROL_FOR_FIELD: Record<LinkField, string> = {
  url: "long-url",
  slug: "home-alias",
  title: "home-title",
  expiresAt: "home-expires",
};

const FIELD_ORDER: readonly LinkField[] = ["url", "slug", "title", "expiresAt"];

/**
 * The hero's form. One headline input, a visible alias beside it, and the two
 * fields nobody needs behind a disclosure.
 *
 * The alias is visible rather than collapsed because with titles optional it
 * is what decides whether a dashboard row is identifiable at all — see the
 * decision log. Its host prefix is the design's own idiom, taken from the
 * create screen: an empty field then reads as *we will generate one* rather
 * than as a requirement you missed.
 */

export const ShortenForm = ({
  onShortened,
  signedIn,
}: {
  /**
   * Whether the visitor has a session, read on the server and passed down.
   *
   * It drives three things: the disclosure's label, whether a Title field
   * exists, and what the expiry hint promises. All three were hardcoded to
   * the anonymous reading until step 11's work, because `auth()` needs
   * `clerkMiddleware()` and `proxy.ts`'s allowlist did not cover `/` — the
   * header fix added it, which is what made this readable at all.
   */
  signedIn: Promise<boolean>;
  /**
   * The whole result, not just the address: the server renders the QR code on
   * create, so passing only the url would mean asking for it again or
   * rendering it in the browser — and `qrcode` has no business in the bundle.
   */
  onShortened: (result: CreateLinkResult) => void;
}) => {
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [showMore, setShowMore] = useState(false);
  const queryClient = useQueryClient();
  const focusAtSubmit = useRef<Element | null>(null);

  /*
   * THE SESSION RESOLVES INTO STATE, AND THE FORM IS NEVER UNMOUNTED.
   *
   * Three shapes were tried. A `<Suspense>` around the HERO was the first and
   * the worst: a fallback and the content replacing it are different trees, so
   * the form was remounted when the session arrived and the url, alias, title,
   * date, open disclosure and any link already made were discarded. I had told
   * Boyan the opposite — that only a prop changed — and a review proved it
   * wrong by reading the prerendered shell, where the signed-out form is
   * already paintable and typeable.
   *
   * Three small boundaries inside the form were the second, with `use()`
   * reading the promise. Measured: the fallback never resolved. After 300ms
   * the disclosure still read "Add an end date" with an already-resolved
   * promise, so `use()` was not delivering the value in a client render at
   * all.
   *
   * This is the third and it is the dull one: hold the answer in state and let
   * an effect fill it in. The signed-out reading renders first — correct while
   * the session is unknown, and the only one that under-promises — then the
   * three branches flip. No boundary, no remount, nothing typed is lost, and
   * the behaviour is a plain re-render anyone can follow.
   */
  const [isSignedIn, setIsSignedIn] = useState(false);

  useEffect(() => {
    let live = true;
    void signedIn.then((value) => {
      if (live) setIsSignedIn(value);
    });
    // Guarded because the promise outlives a form unmounted before it settles,
    // and setting state on a gone component is a warning nobody can action.
    return () => {
      live = false;
    };
  }, [signedIn]);

  const shorten = useMutation({
    mutationFn: createLink,
    onSuccess: (result) => {
      setErrors({});
      setUrl("");
      setSlug("");
      setTitle("");
      setExpiresAt("");
      // Put away with the values it held, or it sits open over empty fields.
      setShowMore(false);
      onShortened(result);
      // The dashboard's cached list predates this link, so it has to be
      // refetched or a link made here is missing from the list it belongs on.
      void queryClient.invalidateQueries({ queryKey: ["links"] });
    },
    onError: (error, variables) => {
      // Every field failure from the one submit, so a bad address and a taken
      // alias are not found a resubmit apart.
      if (isValidationError(error)) {
        const reported: Errors = Object.fromEntries(
          error.issues.map((issue) => [issue.field, issue.message]),
        );

        // An empty field is not a wrong one: the validator can only say the
        // address does not parse, which is unhelpful when there is nothing
        // there at all.
        if (variables.url.trim() === "" && reported.url !== undefined) {
          reported.url = EMPTY_MESSAGE;
        }
        setErrors(reported);
        // A failure in the collapsed fields would otherwise be invisible, and
        // focus cannot land on a control that is not rendered — `flushSync`
        // because batching the open together with the focus call meant the
        // field was still unmounted when `getElementById` ran, and the move
        // the comment promised silently did nothing.
        if (reported.title !== undefined || reported.expiresAt !== undefined) {
          flushSync(() => setShowMore(true));
        }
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
        form: isApiError(error) ? error.message : UNEXPECTED_MESSAGE,
      });
    },
  });

  const payload = () => ({
    url,
    slug: slug.trim() === "" ? undefined : slug.trim(),
    title: title.trim() === "" ? null : title,
    // Converted here, not on the wire as a bare date: a date input names a
    // day in the viewer's calendar, and at step 6 this is parsed in a Vercel
    // function at UTC where that day is not recoverable.
    expiresAt: expiresAt === "" ? null : instantFromDateInput(expiresAt),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    focusAtSubmit.current = document.activeElement;
    // An empty address goes to the validator *with* everything else, because
    // returning early never reached the alias or the date and a hero submitted
    // with two mistakes reported one of them. A form with nothing in it at all
    // is the exception: there is nothing else to say, and sending it would
    // spend one of five creates a minute to be told what we already know.
    const nothingElseEntered =
      slug.trim() === "" && title.trim() === "" && expiresAt === "";
    if (url.trim() === "" && nothingElseEntered) {
      const reported = { url: EMPTY_MESSAGE };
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
    shorten.mutate(payload());
  };

  /** What the collapsed fields hold, for when they are out of sight. */
  const summary = (() => {
    const parts = [
      title.trim() === "" ? null : "a title",
      expiresAt === "" ? null : `stops ${expiresAt}`,
    ].filter((part) => part !== null);
    return parts.length === 0 ? null : `Set: ${parts.join(", ")}.`;
  })();

  const clear = (field: LinkField) =>
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-busy={shorten.isPending}
      className="flex max-w-[34rem] flex-col gap-sm"
    >
      <FormField
        id="long-url"
        label="Long link"
        labelHidden
        hint={URL_HELP}
        error={errors.url}
      >
        {/* Stacked under 40rem, as `app.css` has it: side by side, the button
            squeezes the input to a few characters. */}
        <div className="flex flex-col gap-sm sm:flex-row">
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
              clear("url");
            }}
            aria-describedby="long-url-help"
            aria-invalid={errors.url !== undefined}
            className={`${fieldClassName(errors.url !== undefined, true)} font-outlier`}
          />
          {/*
           * The design's one primary on every screen: ink board, raised, and
           * it goes down when you press it. Full width while the row is
           * stacked, so it reads as the end of the field rather than a button
           * dropped under the left of it.
           */}
          <button
            type="submit"
            disabled={shorten.isPending}
            className="btn-ink max-sm:w-full"
          >
            {shorten.isPending ? "Shortening…" : "Shorten"}
          </button>
        </div>
      </FormField>

      <FormField
        id="home-alias"
        label="Alias"
        labelHidden
        hint={ALIAS_HELP}
        error={errors.slug}
      >
        {/*
         * The border belongs to the two parts, not to a wrapper around them —
         * a wrapper carrying it needs `overflow-hidden` to keep its corners,
         * and that clips the input's focus ring entirely, which is 2px at a
         * 2px offset. Same structure as the create screen's, for the same
         * reason.
         */}
        <div className="flex min-w-0">
          {/* Non-breaking: the host has a hyphen, and left to wrap it splits
              as "tiny-" / "url.vercel.app/". */}
          <span
            className={`flex min-h-[var(--control)] items-center rounded-l-input border border-r-0 bg-paper-2 px-md font-outlier text-sm whitespace-nowrap text-muted ${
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
            id="home-alias"
            name="slug"
            type="text"
            placeholder="your-alias"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              clear("slug");
            }}
            aria-describedby="home-alias-help"
            aria-invalid={errors.slug !== undefined}
            className={`min-h-[var(--control)] w-full min-w-0 rounded-r-input border bg-cotton px-md font-outlier text-sm transition-colors hover:bg-paper-2 ${
              errors.slug === undefined ? "border-rule-2" : "border-error"
            }`}
          />
        </div>
      </FormField>

      <div>
        <button
          type="button"
          onClick={() => setShowMore((open) => !open)}
          aria-expanded={showMore}
          // No `aria-controls`: the panel is only in the tree while it is
          // open, so the id it would name does not exist on first paint, and
          // an ARIA reference to nothing is worse than none. `aria-expanded`
          // on a toggle immediately before the panel carries the same meaning.
          // A 16px line of text was a 16px tap target. The height is the
          // button's own rather than a `::before` laid past the box — which is
          // the design's trick for its small controls, but here the box above
          // and the panel below are both 12px away, so an overlay reaching for
          // 44px would cover the field under it and swallow taps meant for the
          // control, not the label.
          className="inline-flex min-h-[44px] items-center text-xs text-muted underline decoration-rule-2 transition-[text-decoration-color] hover:decoration-accent-2"
        >
          {isSignedIn ? "Add a title or an end date" : "Add an end date"}
        </button>

        {/*
         * Collapsing hides the fields but keeps what is in them — losing a
         * title because a panel was closed would be worse. So when something
         * is set, it is named here: an end date that shortens a link's life
         * must not be able to ride along unseen.
         */}
        {!showMore && summary !== null && (
          <p className="pt-2xs text-xs text-muted">{summary}</p>
        )}

        {/*
         * Rendered only when open rather than hidden with CSS: a collapsed
         * field that is still in the tab order and still announced is a field
         * the disclosure has not actually put away.
         */}
        {showMore && (
          <div className="flex flex-col gap-sm pt-sm">
            {isSignedIn && (
              <FormField
                id="home-title"
                label="Title"
                optional
                hint="Only you see it, in your list of links."
                error={errors.title}
              >
                <input
                  id="home-title"
                  name="title"
                  type="text"
                  maxLength={TITLE_MAX_LENGTH}
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    clear("title");
                  }}
                  aria-describedby="home-title-help"
                  aria-invalid={errors.title !== undefined}
                  className={fieldClassName(errors.title !== undefined)}
                />
              </FormField>
            )}

            <FormField
              id="home-expires"
              label="Stop on"
              optional
              hint={
                isSignedIn
                  ? "Leave empty and it never stops."
                  : "30 days at most without an account, which is also what an empty field gives you."
              }
              error={errors.expiresAt}
            >
              <input
                id="home-expires"
                name="expiresAt"
                type="date"
                value={expiresAt}
                onChange={(event) => {
                  setExpiresAt(event.target.value);
                  clear("expiresAt");
                }}
                aria-describedby="home-expires-help"
                aria-invalid={errors.expiresAt !== undefined}
                className={`${fieldClassName(errors.expiresAt !== undefined)} max-w-[16rem]`}
              />
            </FormField>
          </div>
        )}
      </div>

      {errors.form !== undefined && (
        <p role="alert" className="text-sm text-error">
          {errors.form}
        </p>
      )}
    </form>
  );
};

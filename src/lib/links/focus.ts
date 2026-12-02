import type { LinkField } from "@/lib/api/types";

/**
 * Whatever a form sends, which this only ever compares. Each form has its own
 * payload type — a create and a change are not the same request — and the
 * question here is the same for both: has any of it moved since the submit?
 */
type Submitted = Readonly<Record<string, unknown>>;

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
 *
 * Neither signal is enough on its own, and the cursor can sit in the field it
 * was submitted from and still be in use — so `submitted` and `current` are
 * compared too, and a form whose contents changed since the submit this answer
 * belongs to keeps its focus. That check lives here rather than in the callers
 * because a caller holding half the guard is how the hero form came to pull
 * focus out of a field mid-word while the create screen did not.
 *
 * Shared by both create forms, which report the same failures against
 * different control ids — hence the map rather than a hardcoded one.
 */
export const focusFirstFailure = ({
  errors,
  focusAtSubmit,
  submitted,
  current,
  controlForField,
  fieldOrder,
}: {
  errors: Partial<Record<LinkField | "form", string>>;
  focusAtSubmit: Element | null;
  /** What was sent, as the mutation recorded it. */
  submitted: Submitted;
  /** What the form holds now. Different means the user has kept typing. */
  current: Submitted;
  /** Field to the id of the control that carries it. */
  controlForField: Partial<Record<LinkField, string>>;
  /** The order the form reads in, which decides which failure is "first". */
  fieldOrder: readonly LinkField[];
}) => {
  if (JSON.stringify(current) !== JSON.stringify(submitted)) return;

  const active = document.activeElement;
  const nobodyHasFocus = active === null || active === document.body;
  if (!nobodyHasFocus && active !== focusAtSubmit) return;

  const field = fieldOrder.find((name) => errors[name] !== undefined);
  if (field === undefined) return;

  const control = controlForField[field];
  if (control === undefined) return;

  document.getElementById(control)?.focus();
};

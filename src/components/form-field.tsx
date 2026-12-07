/**
 * Label, control, hint and error for one field.
 *
 * The hint and the error share one element, because they occupy the same place
 * and a field should never show both — an error replaces the advice it proves
 * you did not follow. That element is always rendered and always has the same
 * id, so `aria-describedby` on the control never has to change and a screen
 * reader hears the message appear rather than a new relationship form.
 */
export const FormField = ({
  id,
  label,
  optional = false,
  labelHidden = false,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  /** For the hero, where the heading above already says what the field takes. */
  labelHidden?: boolean;
  /**
   * A node rather than a string, so a value that streams in can live here —
   * the homepage's expiry hint depends on the session, which arrives after
   * the shell.
   */
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
}) => (
  <div className="flex flex-col gap-2xs">
    <label htmlFor={id} className={labelHidden ? "sr-only" : "text-sm"}>
      {label}
      {/*
       * Rendered even when the label is hidden: hidden means hidden from
       * sight, and a screen reader is then the only thing reading the label
       * at all, so suppressing it there suppresses it for its one audience.
       */}
      {optional && <span className="text-muted"> (optional)</span>}
    </label>

    {children}

    {/*
     * `min-h-[1lh]` is the design's `.help`: one line of space held whether or
     * not there is anything in it. Without it an empty hint collapses to
     * nothing and the first error pushes everything below it down the page —
     * the form moves at the moment you are reading why it did not go through.
     */}
    <p
      id={`${id}-help`}
      aria-live="polite"
      className={`min-h-[1lh] text-xs ${error === undefined ? "text-muted" : "text-error"}`}
    >
      {error ?? hint ?? ""}
    </p>
  </div>
);

/**
 * The shared control styling, so a field looks the same wherever it is used.
 *
 * `large` is the design's `.input--lg`: the hero's one headline field, sized to
 * stand level with the `btn-ink` beside it. Everything else is `--control`.
 */
export const fieldClassName = (invalid: boolean, large = false) =>
  `w-full min-w-0 rounded-input border bg-cotton px-md text-sm transition-colors hover:bg-paper-2 ${
    large ? "min-h-[var(--control-lg)]" : "min-h-[var(--control)]"
  } ${invalid ? "border-error" : "border-rule-2"}`;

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
  hint?: string;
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

    <p
      id={`${id}-help`}
      aria-live="polite"
      className={`text-xs ${error === undefined ? "text-muted" : "text-error"}`}
    >
      {error ?? hint ?? ""}
    </p>
  </div>
);

/** The shared control styling, so a field looks the same wherever it is used. */
export const fieldClassName = (invalid: boolean) =>
  `w-full rounded-input border bg-cotton px-md py-sm text-sm ${
    invalid ? "border-error" : "border-rule-2"
  }`;

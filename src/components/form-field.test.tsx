import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FormField } from "@/components/form-field";

/**
 * The field both create forms are built from, so its two contracts are worth
 * holding: one element carries the hint and the error, and a hidden label is
 * hidden from sight rather than from everyone.
 */
describe("a form field", () => {
  it("describes the control with its hint, and replaces it with the error", () => {
    const { rerender } = render(
      <FormField id="thing" label="Thing" hint="Only you see it.">
        <input id="thing" aria-describedby="thing-help" />
      </FormField>,
    );

    expect(screen.getByLabelText("Thing")).toHaveAccessibleDescription(
      "Only you see it.",
    );

    rerender(
      <FormField id="thing" label="Thing" hint="Only you see it." error="No.">
        <input id="thing" aria-describedby="thing-help" />
      </FormField>,
    );

    // One element, so the control's `aria-describedby` never changes and a
    // reader hears the message appear rather than a new relationship form.
    expect(screen.getByLabelText("Thing")).toHaveAccessibleDescription("No.");
  });

  it("keeps “(optional)” in a label that is only hidden from sight", () => {
    render(
      <FormField id="thing" label="Thing" optional labelHidden>
        <input id="thing" />
      </FormField>,
    );

    // A screen reader is the only thing reading a hidden label, so dropping
    // the word there drops it for its one audience.
    expect(screen.getByLabelText("Thing (optional)")).toBeInTheDocument();
  });
});

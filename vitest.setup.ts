import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * jsdom does not implement `HTMLDialogElement`, so `showModal` and `close` are
 * missing entirely and any component using a native `<dialog>` throws.
 *
 * This fills in the open/close state and the `close` event, which is what our
 * own wiring depends on. It does **not** reproduce the behaviour the native
 * element is chosen for — the focus trap, the inert page behind it, and
 * Escape-to-close are the browser's, and nothing here tests them. A browser
 * test is the only thing that can.
 */
if (typeof HTMLDialogElement !== "undefined") {
  const proto = HTMLDialogElement.prototype as unknown as {
    showModal?: () => void;
    show?: () => void;
    close?: (returnValue?: string) => void;
  };

  if (proto.showModal === undefined) {
    const open = function (this: HTMLDialogElement) {
      this.open = true;
    };
    proto.showModal = open;
    proto.show = open;
    proto.close = function (this: HTMLDialogElement, returnValue?: string) {
      this.open = false;
      if (returnValue !== undefined) this.returnValue = returnValue;
      this.dispatchEvent(new Event("close"));
    };
  }
}

afterEach(() => {
  cleanup();
});

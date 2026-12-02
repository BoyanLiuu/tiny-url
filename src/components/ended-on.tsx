"use client";

import { useSyncExternalStore } from "react";

/**
 * The date a link stopped, read the way the value itself asks to be read.
 *
 * Two shapes arrive here, and only one of them involves a timezone:
 *
 *  - **A calendar day** (`2026-10-31`), which is what a hand-typed `?until=`
 *    carries. A day is not a moment and needs no zone to print: built at UTC
 *    and formatted at UTC, it reads as the day it says everywhere, and the
 *    server and the browser cannot disagree about it.
 *  - **An instant**, which is what `expires_at` is and what step 5 will pass.
 *    That one does need a zone, and the right one is the reader's.
 *
 * For the instant, **two passes, which is the only thing that actually works.**
 * `Intl.DateTimeFormat` with no `timeZone` resolves to the *process's* zone,
 * and both pages that show this render on the server — UTC on Vercel. An
 * expiry is stored as the last moment of a day in its owner's zone, so
 * formatting it there moves it: a link ended on 31 October in Los Angeles was
 * being announced to every visitor as 1 November. So the first pass formats at
 * UTC, which the server and the client's hydration render agree on, and the
 * second — after mount — formats where the reader is.
 *
 * `suppressHydrationWarning` looks like the shorter answer and is not one: it
 * silences the warning and leaves the server's text in the DOM, so the date
 * never gets corrected at all.
 *
 * Without JavaScript an instant still carries a date, off by at most a day,
 * and a calendar day is exact. The `dateTime` attribute carries the original
 * value in every pass, which is the one form everything agrees on.
 */
const SHAPE = { day: "numeric", month: "long", year: "numeric" } as const;

const AT_UTC = new Intl.DateTimeFormat("en-GB", { ...SHAPE, timeZone: "UTC" });

const HERE = new Intl.DateTimeFormat("en-GB", SHAPE);

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * "Is there a browser yet": false while the server renders and through
 * hydration, true on the render after it. `useSyncExternalStore` rather than
 * `setState` in an effect — it is the same two passes without a second render
 * being scheduled from inside the first, which is what the lint rule objects
 * to and React calls a cascading render.
 */
const NEVER_CHANGES = () => () => {};

export const EndedOn = ({ expiresAt }: { expiresAt: string }) => {
  const hydrated = useSyncExternalStore(
    NEVER_CHANGES,
    () => true,
    () => false,
  );

  const parts = DATE_ONLY.exec(expiresAt);

  const when =
    parts === null
      ? (hydrated ? HERE : AT_UTC).format(new Date(expiresAt))
      : AT_UTC.format(
          new Date(
            Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])),
          ),
        );

  return <time dateTime={expiresAt}>{when}</time>;
};

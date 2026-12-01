import NextLink from "next/link";

import { LinkForm } from "@/components/link-form";

export const metadata = { title: "New link · tiny-url" };

export default function NewLinkPage() {
  return (
    <main className="container-page py-2xl">
      <nav aria-label="Breadcrumb" className="pb-xs text-sm">
        <ol className="flex items-center gap-2xs text-muted">
          <li>
            <NextLink href="/dashboard" className="underline">
              Your links
            </NextLink>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">New link</li>
        </ol>
      </nav>

      <h1 className="pb-lg text-display">New link</h1>

      <div className="grid items-start gap-2xl lg:grid-cols-[minmax(0,1fr)_18rem]">
        <LinkForm />

        <aside className="flex flex-col gap-sm">
          <h2 className="text-title">When a link stops</h2>
          {/*
           * The design's copy reads "On the date, or at the click limit".
           * Click limits were cut, so the date is the only way a link stops on
           * its own — `is_active` is the owner switching it off by hand.
           */}
          <p className="text-sm text-muted">
            On the date you set, visitors see a page that says the link has
            ended and why, never a blank error.
          </p>
          {/*
           * The design offers a "See that page" link to the 410 screen. That
           * screen lands with the redirect at step 5; until it does, the link
           * would promise it and go to the list instead — and, being a client
           * navigation, would take a half-filled form with it.
           */}
        </aside>
      </div>
    </main>
  );
}

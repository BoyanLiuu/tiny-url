# tiny-url

A URL shortener whose analytics record when a link was opened and never who
opened it. Anyone can paste a long URL and get a short one with no account;
signing in buys a link with no expiry date, a dashboard, and per-link analytics
— clicks over time, referrers, devices, countries.

Visitors are counted through a hash of their address and a secret held outside
the database. No raw IP is ever stored, so no one — the link's owner included —
can identify an individual visitor.

The build plan, the architecture document and the design system this was built
against are kept outside this repository and are not published, so they are
described here rather than linked.

## Status

Step 1 of 16: the scaffold. No database, no Redis, no authentication, and no
product behaviour yet. The next step builds every screen against an in-memory
mock API, so the whole app is clickable before any of it is real.

## Running it

```bash
pnpm install
pnpm dev            # http://localhost:3101
```

`pnpm check` is the full gate — typecheck, lint, format check, unit tests, then
a production build. Run it before asking for a review.

| Command                             | What it does                                |
| ----------------------------------- | ------------------------------------------- |
| `pnpm dev`                          | dev server on port 3101, bound to localhost |
| `pnpm typecheck`                    | `next typegen` then `tsc --noEmit`          |
| `pnpm lint`                         | ESLint                                      |
| `pnpm format` / `pnpm format:check` | Prettier, with the Tailwind class sorter    |
| `pnpm test`                         | Vitest unit tests                           |
| `pnpm build`                        | production build                            |

## Stack

Next.js 16 (App Router) and React 19 with TypeScript, Tailwind CSS v4, deployed
on Vercel. Later steps add Prisma over Postgres, Upstash Redis for the short-code
counter and the redirect cache, and Clerk for sign-in. None of those are wired
yet.

The dashboard is a client-rendered application over a REST API rather than
server components with server actions. That is a deliberate departure from the
workspace default, and the reason is recorded with the design documents: the
analytics page was always going to be client-rendered, because changing the date
range is not a navigation and so has no server render to hang on.

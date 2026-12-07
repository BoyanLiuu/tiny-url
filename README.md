<p align="center">
  <img src="./assets/readme/hero.svg" width="100%"
       alt="tiny-url — analytics that record when a link was opened, never who. A long Google search URL collapses to tinyl.vercel.app/code-source, and one recorded click shows a time, a referrer, a country and a visitor hash.">
</p>

<p align="center">
  <a href="https://tinyl.vercel.app"><strong>tinyl.vercel.app</strong></a>
  &nbsp;·&nbsp; Next.js 16 &nbsp;·&nbsp; Postgres &nbsp;·&nbsp; Redis &nbsp;·&nbsp; 518 tests
</p>

Paste a long link, get a short one, and see when it gets opened. No account
needed to shorten. Signing in is what buys a link with no expiry date, a
dashboard, and per-link analytics.

The analytics deliberately stop short of identifying anyone. A visitor is
counted as `sha256(ip + secret)`, truncated — the secret lives outside the
database and never changes, so the same person is recognisable as _a_ returning
visitor and identifiable as _no one_. No raw address is written, and no cookie
is set for a visitor: the redirect and the homepage both answer with zero
`Set-Cookie` headers. The link's owner cannot learn who clicked, and neither
can I.

## Look before you click

Add `+` to any short link and it shows you where it goes without counting a
visit:

```
tinyl.vercel.app/code-source+
```

<p align="center">
  <img src="./assets/readme/preview.png" width="700"
       alt="The preview page for tinyl.vercel.app/code-source, naming github.com as the destination, with the full URL beneath it and the line: Looking is not a visit — this did not count as a click, and the owner sees nothing. Following the link below does.">
</p>

This is the one claim a stranger can check for themselves, which is why it is
the one the page states plainly.

## How a short link works

A short code is **not random**. Redis `INCR` hands out the next integer, which
is multiplied by a secret odd factor modulo 62⁶ and then base62-encoded to six
characters. The multiplication is a bijection, so codes cannot collide — and
because it scrambles, consecutive links do not produce consecutive codes. A raw
counter would publish a browsable index of every link on the site, which is how
researchers have surfaced private documents from other shorteners.

Every visit is a **302, never a 301**. A 301 is cached by the browser
permanently, so the second visit never reaches the server — which costs the
ability to change where a link points, the ability to expire it, and the click
itself.

The click is written **after** the redirect has already been sent, so recording
it never delays the person following the link.

## Running it

```bash
pnpm install
pnpm dev            # http://localhost:3101
```

`pnpm check` is the full gate: typecheck, lint, format check, 518 unit tests,
then a production build.

| Command           | What it does                                               |
| ----------------- | ---------------------------------------------------------- |
| `pnpm dev`        | dev server on port 3101, bound to localhost                |
| `pnpm check`      | the whole gate — run this before asking for a review       |
| `pnpm test`       | Vitest unit tests                                          |
| `pnpm test:db`    | the same suite plus 101 tests against a real Postgres      |
| `pnpm db:migrate` | apply migrations (`migrate deploy`; they are hand-written) |

Configuration is documented in `.env.example`, including the two variables that
must never be rotated once there is data.

## Built with

Next.js 16 App Router and React 19, TypeScript, Tailwind CSS v4. Prisma 7 over
Postgres, Upstash Redis for the counter and the rate limits, Clerk for sign-in,
deployed on Vercel.

The dashboard is a client-rendered app over a REST API rather than server
components with server actions. That was a deliberate reversal: the analytics
page was always going to be client-rendered, because changing the date range is
not a navigation and so has no server render to hang on.

## What it measures, and what it does not

Measured on the deployment, from a laptop:

|                |    p50 | notes                               |
| -------------- | -----: | ----------------------------------- |
| static asset   |  72 ms | the network floor from here         |
| redirect, warm |  98 ms | so the database costs about 26 ms   |
| redirect, cold | ~1.1 s | an idle serverless function booting |

A Redis cache in front of the redirect was planned, measured, and **not built**.
Warm, there was nothing to win. Cold, the second is the function boot — which
Redis does not remove, only edge middleware would. One source of truth for a
link's destination was judged worth more than that, for a shortener at this
scale.

Two other planned pieces were cut for the same reason: a synthetic-traffic
script and a nightly rollup table, both of which existed to make a performance
comparison that stopped being meaningful once the real numbers arrived.

The architecture document, build plan and design system this was built against
are kept outside this repository, so they are described here rather than linked.

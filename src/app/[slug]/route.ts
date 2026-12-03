import { after, NextResponse, type NextRequest } from "next/server";

import { ipHashPepper } from "@/lib/clicks/config";
import { enrichClick } from "@/lib/clicks/enrich";
import { db } from "@/lib/db/client";
import { findRedirectTarget, recordClick } from "@/lib/links/lookup";
import { couldBeSlug, decideRedirect, readSlug } from "@/lib/redirect";

/**
 * `GET /:slug` — the product's only hot path. ARCHITECTURE §5.
 *
 * NO `export const runtime = "nodejs"`, which §5 and §9 both ask for. Next 16
 * refuses it outright when `cacheComponents` is on: *"Route segment config
 * `runtime` is not compatible with `nextConfig.cacheComponents`."* It is also
 * unnecessary — Node is the default for a route handler and the edge runtime
 * is opt-in — so the declaration the architecture specifies is one this
 * project cannot write and does not need. Measured, not assumed.
 *
 * NO EDGE LAYER AND NO CACHE, as §5 says for this step: there is nothing to
 * read until step 11. The lookup is Prisma, which is why this is a route
 * handler in Node and not middleware.
 *
 * HOW THE ERROR BODIES GET THEIR STATUS. §5 wants 410 for a link that existed
 * and 404 for one that never did, with the designed pages as the body. Next 16
 * gives no way to set a status from a page, and a route handler cannot render
 * one — `notFound()` here answers 404 with an EMPTY body, and
 * `NextResponse.rewrite` is a 500. So the handler fetches the app's own page
 * over loopback and serves that HTML under the status it wants. Measured: the
 * real 26KB page, correct hashed stylesheet, status 410.
 *
 * The cost is one internal request, and it is paid only on the error paths —
 * a working link never makes it. Step 11's middleware can rewrite instead,
 * which needs neither the fetch nor the two body routes.
 */
export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) => {
  const { slug, preview } = readSlug((await context.params).slug);

  /*
   * Nothing that cannot be a slug goes any further — BEFORE the preview
   * branch, not after it. `[slug]` matches every single segment at the root,
   * so without this a browser asking for `/favicon.ico` spent a database
   * query and an internal page fetch on every page load. Below the preview
   * branch it also left a hole: `/favicon.ico+` or a 40-character `/xxx…+`
   * skipped the guard entirely and went on to query from the preview page.
   */
  if (!couldBeSlug(slug)) {
    /*
     * A BARE 404, not the designed page — the guard above claimed to make this
     * cheap and only half did. The loopback fetch and a full page render were
     * still paid, measured at 26KB of HTML for every `/favicon.ico` a browser
     * asks for, on every page load.
     *
     * Nothing is lost: a path that cannot be a slug is overwhelmingly a
     * machine asking — favicon, robots.txt, apple-touch-icon, `.well-known`.
     * A human mistyping a short link almost always produces something still
     * slug-shaped, and that case falls through below and gets the real page.
     */
    return new NextResponse("No link at this address.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  /*
   * A preview is a page, not a status, so it is the one case that redirects
   * rather than being served here. It also means the preview page does its
   * own lookup: handing it the destination in a query string would make
   * `/preview?to=anywhere` a page on our domain vouching for an address we
   * never issued.
   */
  if (preview) {
    return NextResponse.redirect(new URL(`/preview/${slug}`, request.url), 302);
  }

  const target = await findRedirectTarget(db, slug);
  const decision = decideRedirect(target, new Date());

  if (decision.kind === "go") {
    /*
     * THE ADDRESS IS PARSED BEFORE THE CLICK IS REGISTERED, and the order is
     * the point. `NextResponse.redirect` throws on an address it cannot
     * parse, which would make one bad row a 500 on the product's only hot
     * path — and registering the click first meant a row that redirects
     * nowhere still counted a visit that never happened.
     *
     * Nothing should be able to store such an address: every write goes
     * through `assertValidDestination`. So reaching this means a write
     * bypassed validation, and the recipient is told there is no usable link
     * rather than shown a stack trace. `LinkPreview` tolerates the same value
     * for the same reason; the two now agree.
     */
    let destination: URL;
    try {
      destination = new URL(decision.target.destinationUrl);
    } catch {
      return bodyWithStatus(
        request,
        `/missing?slug=${encodeURIComponent(slug)}`,
        404,
      );
    }

    /*
     * `after` so the insert does not sit between the visitor and the site they
     * asked for. §5 writes this as `waitUntil(recordClick())`, which is the
     * same idea in the edge runtime's vocabulary; `after` is Next's own for a
     * Node handler, and it runs the callback once the response is sent.
     *
     * A failure here is swallowed deliberately. A click that cannot be
     * recorded is a lost row; a click that throws after the response is a
     * logged error nobody can act on, and there is no way to tell the visitor
     * — they are already gone. Losing the row is the right failure, and §5's
     * deferred buffering is the design that would stop losing them.
     *
     * A PREVIEW NEVER REACHES HERE: its branch returns above, before the
     * lookup. That is the whole enforcement of "looking is not a visit" —
     * structural, not a flag, which is why there is no predicate to consult.
     */
    /*
     * READ BEFORE `after`, DELIBERATELY. Step 8's enrichment comes off this
     * request's headers, and `after` runs once the response is sent — so the
     * headers are read here, while the request is unambiguously live, and six
     * plain values go into the closure.
     *
     * It costs a UA regex on the hot path, which is the trade: parsing inside
     * `after` would be free here and would depend on a request object
     * outliving its response.
     */
    const enrichment = enrichClick(request.headers, ipHashPepper());

    after(async () => {
      try {
        await recordClick(db, decision.target.id, enrichment);
      } catch {
        // Intentionally silent. See above.
      }
    });

    /*
     * 302, never 301. A 301 is cached by the browser permanently, so the
     * second visit never reaches us — which costs the ability to change where
     * a link points, the ability to expire it, and the click itself. Two of
     * those three are capabilities in this project's scope, so the status is
     * load-bearing rather than conventional.
     */
    return NextResponse.redirect(destination, 302);
  }

  if (decision.kind === "paused") {
    return bodyWithStatus(
      request,
      `/ended?reason=paused&slug=${encodeURIComponent(decision.slug)}`,
      410,
    );
  }

  if (decision.kind === "expired") {
    return bodyWithStatus(
      request,
      `/ended?reason=date&slug=${encodeURIComponent(decision.slug)}` +
        `&until=${encodeURIComponent(decision.expiresAt)}`,
      410,
    );
  }

  return bodyWithStatus(
    request,
    `/missing?slug=${encodeURIComponent(slug)}`,
    404,
  );
};

/**
 * Serves one of the app's own pages under a status it could not set itself.
 *
 * If the fetch fails the status is still right and the body is plain text:
 * a recipient seeing an unstyled "this link has ended" is a worse page, and a
 * recipient seeing a 200 or a crash is a wrong answer.
 */
const bodyWithStatus = async (
  request: NextRequest,
  path: string,
  status: 404 | 410,
) => {
  const fallback =
    status === 404 ? "No link at this address." : "This link has ended.";

  try {
    const page = await fetch(new URL(path, request.url));
    /*
     * `page.ok` matters: without it a 500 from the body page is served
     * verbatim under a 410, so the recipient reads Next's error screen while
     * the status claims a considered answer. The status is ours either way;
     * only the body is borrowed, and a borrowed body that failed is worth
     * less than one plain sentence.
     */
    if (!page.ok) throw new Error(`body page answered ${page.status}`);

    return new NextResponse(await page.text(), {
      status,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } catch {
    return new NextResponse(fallback, {
      status,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
};

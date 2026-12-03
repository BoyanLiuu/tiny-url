// @vitest-environment node

import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { RESERVED_SLUGS } from "@/lib/links/validate";

/**
 * Every root-level route this app serves must be a reserved slug.
 *
 * WHY THIS IS DERIVED AND NOT A LIST. Next matches a static segment before
 * `[slug]`, so an alias named after a real page is accepted at creation and
 * then permanently shadowed: the owner holds a short link that can never
 * resolve, nothing reports it, and the only fix is deleting their link. Two
 * routes — `ended` and `design` — had already been missing from the denylist
 * for several steps when a review found them, which is exactly what a list
 * maintained by memory does.
 *
 * So this walks `src/app` instead. Adding a page at the root now fails this
 * test until the slug is reserved, which is the only version of this rule that
 * survives the next person adding a route.
 */

const APP = join(process.cwd(), "src/app");

/**
 * The root-level URL segments the app router serves.
 *
 * Route groups — `(marketing)` — are not URL segments, so their children are
 * read as root-level. Dynamic segments (`[slug]`) and private folders (`_x`)
 * are not names anyone can collide with.
 */
const rootSegments = (dir = APP, out = new Set<string>()): Set<string> => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const name = entry.name;
    if (name.startsWith("[") || name.startsWith("_") || name.startsWith(".")) {
      continue;
    }

    if (name.startsWith("(") && name.endsWith(")")) {
      // A route group contributes no segment of its own; its children are
      // still at the root.
      rootSegments(join(dir, name), out);
      continue;
    }

    out.add(name);
  }
  return out;
};

describe("reserved slugs", () => {
  it("covers every root-level route in the app router", () => {
    const unreserved = [...rootSegments()].filter(
      (segment) => !RESERVED_SLUGS.has(segment),
    );

    expect(
      unreserved,
      `these root routes are claimable as aliases and would be permanently ` +
        `shadowed by the page: ${unreserved.join(", ")}. Add them to ` +
        `RESERVED_SLUGS in src/lib/links/validate.ts.`,
    ).toEqual([]);
  });

  it("actually found the routes, so an empty walk cannot pass it", () => {
    // Without this, a broken path or a renamed `src/app` makes the test above
    // vacuously true — the failure mode of every test that asserts an empty
    // list.
    const segments = rootSegments();
    expect(segments.size).toBeGreaterThan(2);
    expect(segments).toContain("dashboard");
    expect(segments).toContain("preview");
  });
});

import { afterEach, describe, expect, it } from "vitest";

import { poolMax } from "@/lib/db/client";

/**
 * `poolMax` only, and that is the whole point of it being exported.
 *
 * Importing this file must not open a connection, which is what `client.ts`'s
 * lazy construction buys — so this suite runs in the default environment with
 * no database and no `.env`, like every other unit test here.
 */

const original = process.env.DATABASE_POOL_MAX;

afterEach(() => {
  if (original === undefined) delete process.env.DATABASE_POOL_MAX;
  else process.env.DATABASE_POOL_MAX = original;
});

describe("poolMax", () => {
  it("defaults to 3 when nothing is set", () => {
    delete process.env.DATABASE_POOL_MAX;
    expect(poolMax()).toBe(3);
  });

  it("takes a positive integer", () => {
    process.env.DATABASE_POOL_MAX = "6";
    expect(poolMax()).toBe(6);
  });

  it("falls back rather than coercing junk to a pool of nothing", () => {
    /*
     * The bug this guards. An environment variable is always a STRING, so an
     * empty or unparseable one survives a `??` check and then coerces: `Number("")`
     * is 0, and a pool of 0 can never hand out a connection. The symptom is
     * every query hanging, which reads as a network problem.
     */
    for (const value of ["", " ", "none", "0", "-1", "2.5", "NaN"]) {
      process.env.DATABASE_POOL_MAX = value;
      expect(poolMax(), `for ${JSON.stringify(value)}`).toBe(3);
    }
  });
});

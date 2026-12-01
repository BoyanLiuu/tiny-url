import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // `.tsx` matters: with only `.test.ts` a component test is collected as
    // nothing at all and the run passes without having run it.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: ["e2e/**", "node_modules/**"],
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    // Pinned, and deliberately not UTC: dates here are entered as calendar
    // days and stored as instants, and at UTC the two coincide, so a test
    // cannot tell a correct conversion from a missing one.
    //
    // Most of the expiry tests are written explicitly enough to fail at any
    // offset — measured by reverting the local-day parse under `TZ=UTC`, where
    // two of the three still failed. What the pin earns is the third, which
    // matches a date field against the timestamp it was filled from, plus
    // determinism for every date assertion wherever the suite runs.
    env: { TZ: "America/Los_Angeles" },
  },
});

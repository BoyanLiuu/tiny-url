import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `partialPrefetching` is deliberately absent, though `create-next-app`
  // generates it alongside `cacheComponents`. With it on, every route logs two
  // dev-overlay errors — "Could not validate `instant`", caused by a missing
  // `instant-validation/boundary.js` export that Next's own message calls a
  // probable RSC bundler bug. Production builds fine either way, so the only
  // effect is a permanent "2 Issues" badge that teaches you to ignore the
  // overlay. Re-test it on a Next upgrade before adding it back.
  cacheComponents: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

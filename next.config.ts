import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Off deliberately, and set rather than omitted — omitting it builds with a
  // warning asking for an explicit value. `create-next-app` generates it as
  // true, and with it on every route logs two dev-overlay errors ("Could not
  // validate `instant`"), caused by a missing `instant-validation/boundary.js`
  // export that Next's own message calls a probable RSC bundler bug.
  // Production builds fine either way, so the cost is a permanent "2 Issues"
  // badge that teaches you to ignore the overlay.
  //
  // This is temporary by design: Next says both land everywhere in the next
  // major and these options go away, so re-test it on each upgrade.
  partialPrefetching: false,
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

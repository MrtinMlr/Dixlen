import type { NextConfig } from "next";

// Demo mode: the static GitHub Pages preview. NEXT_PUBLIC_DEMO=1 is
// inlined at build time (see lib/demo.ts) and flips the app to mock data
// + a signed-out start; this config flips the *build* to a static
// export served from the /Dixlen subpath on GitHub Pages. The normal
// build below is untouched.
//
// - output: 'export' — no server, no rewrites, no server actions.
// - basePath '/Dixlen' — Pages serves the repo at mrtinmlr.github.io/Dixlen.
// - trailingSlash — the export emits directory index.html files, which
//   Pages serves at clean URLs (/groups/, /marketplace/cart/, ...).
// - images unoptimized — the export has no image optimizer server.
// - NO cacheComponents: in Next 16.4.6, `output: 'export'` +
//   cacheComponents is a hard incompatibility — the final copy step
//   throws "Invariant: PPR cannot be enabled in export mode". The app's
//   pages set `export const instant = false`, which *requires*
//   cacheComponents, so the demo build script strips those lines for
//   the demo build only (and restores them after). See
//   scripts/build-demo.mjs.
const isDemo = process.env.NEXT_PUBLIC_DEMO === "1";

const demoConfig: NextConfig = {
  output: "export",
  basePath: "/Dixlen",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const nextConfig: NextConfig = isDemo
  ? demoConfig
  : {
      /* config options here */
      cacheComponents: true,
      partialPrefetching: true,
  // Dev previews run behind a single public tunnel: the browser talks only
  // to this server, and /api/* is proxied to the local Rust API (port 3001).
  // This avoids a second tunnel URL for the API (tunnel subdomains rotate
  // and break the login otherwise).
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://127.0.0.1:3001/:path*",
      },
    ];
  },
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

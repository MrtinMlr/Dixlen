// Demo-mode flag for the GitHub Pages static preview.
//
// NEXT_PUBLIC_DEMO=1 is set only by the demo build (scripts/build-demo.mjs
// + the demo branch in next.config.ts). It is inlined at build time, so
// `if (IS_DEMO)` branches are dead-code-eliminated from the normal build
// and the normal app (Rust API on ports 3000/3002) is completely
// unaffected. In demo mode the app serves the mock world from
// lib/demo-data.ts instead of the API, and the login gate is bypassed
// with a signed-in demo user (Marina).
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

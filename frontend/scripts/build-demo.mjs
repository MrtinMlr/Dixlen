// Build the static GitHub Pages demo from the real React app.
//
//   npm run build:demo
//
// What it does:
//   1. Checks app/login/page.tsx and app/register/page.tsx are clean in
//      git (so the swap below never loses uncommitted work).
//   2. Swaps in the demo variants (page.demo.tsx) over page.tsx — the
//      real pages define server actions, which a static export refuses
//      even to build. The originals are backed up to /tmp and restored
//      in a finally block, so a failed build never leaves the tree
//      swapped.
//   3. Strips `export const instant = false;` from every page — the
//      `instant` route-segment config requires `cacheComponents`, and
//      in Next 16.4.6 `output: 'export'` + cacheComponents is a hard
//      incompatibility (the final copy step throws "Invariant: PPR
//      cannot be enabled in export mode"). Stripped files are backed
//      up to /tmp and restored in the same finally block.
//   4. Runs `NEXT_PUBLIC_DEMO=1 npx next build` (output: 'export',
//      basePath /Dixlen — see next.config.ts).
//   5. Rsyncs out/ into ../docs/ (the Pages source), deleting the old
//      hand-made demo files but keeping docs/design-ref/, *.md and
//      *.sql.
//
// The normal build is untouched: `npm run build` never runs this script
// and never sees NEXT_PUBLIC_DEMO.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { globSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = join(root, "..", "docs");
const outDir = join(root, "out");
const tmpDir = join("/tmp", "dixlen-demo-swap");

const pages = [
  ["app/login/page.tsx", "app/login/page.demo.tsx"],
  ["app/register/page.tsx", "app/register/page.demo.tsx"],
];

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0)
    throw new Error(`${cmd} ${args.join(" ")} exited ${res.status}`);
}

function gitStatusClean(paths) {
  const res = spawnSync("git", ["status", "--porcelain", ...paths], {
    cwd: root,
    encoding: "utf8",
  });
  if (res.error) throw res.error;
  return res.stdout.trim() === "";
}

// Files whose `export const instant = false;` line is stripped for the
// demo build (backup path -> original path).
const stripped = [];

try {
  // Every file this script will touch must be clean in git first, so a
  // failed build can never lose uncommitted work. (Computed pre-swap:
  // the real login/register pages DO have an `instant` line.)
  const instantFilesPreSwap = globSync("app/**/page.tsx", { cwd: root }).filter(
    (f) => readFileSync(join(root, f), "utf8").includes("export const instant = false;"),
  );
  const touched = [
    "app/login/page.tsx",
    "app/register/page.tsx",
    ...instantFilesPreSwap,
  ];
  if (!gitStatusClean(touched)) {
    throw new Error(
      "Files the demo build swaps or strips have uncommitted changes — commit them first so the demo build cannot lose work.",
    );
  }

  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  // Swap in the demo variants.
  for (const [real, demo] of pages) {
    const realPath = join(root, real);
    const demoPath = join(root, demo);
    const backupPath = join(tmpDir, real.replaceAll("/", "_"));
    cpSync(realPath, backupPath);
    cpSync(demoPath, realPath);
  }
  console.log("Demo login/register pages swapped in.");

  // Strip `export const instant = false;` everywhere it appears.
  // NOTE: the list is computed AFTER the swap on purpose — the demo
  // login/register variants have no `instant` line, so they must not
  // be backed up (and later restored) here; the swap backups above own
  // those two files.
  const instantFiles = globSync("app/**/page.tsx", { cwd: root }).filter(
    (f) => readFileSync(join(root, f), "utf8").includes("export const instant = false;"),
  );
  for (const f of instantFiles) {
    const realPath = join(root, f);
    const backupPath = join(tmpDir, `instant_${f.replaceAll("/", "_")}`);
    cpSync(realPath, backupPath);
    writeFileSync(
      realPath,
      readFileSync(realPath, "utf8").replaceAll(
        "export const instant = false;\n",
        "",
      ),
    );
    stripped.push([backupPath, realPath]);
  }
  console.log(`Stripped \`instant = false\` from ${instantFiles.length} pages.`);

  // Raster icons from public/logo.svg (binaries are generated, not
  // pushed): favicon, PWA sizes, apple-touch, OG card.
  run("node", ["scripts/generate-icons.mjs"], { cwd: root });

  // Build the static export.
  run("npx", ["next", "build"], {
    cwd: root,
    env: {
      ...process.env,
      NEXT_PUBLIC_DEMO: "1",
      // Real-account auth + messages talk to the Cloudflare test
      // backend; baked here because CI cannot set it (the workflow
      // file is not pushable through the API).
      NEXT_PUBLIC_API_URL:
        process.env.NEXT_PUBLIC_API_URL ??
        "https://dixlen-api.dixlen.workers.dev",
    },
  });

  if (!existsSync(join(outDir, "index.html"))) {
    throw new Error("Export produced no out/index.html — build failed?");
  }

  // Deploy the export into docs/ (Pages source), keeping the reference
  // material and the docs that live there.
  //
  // NOTE: do NOT exclude the .txt files. In `output: 'export'` mode the
  // client router fetches the RSC flight payload for a route as
  // `<route>/index.txt` (see fetch-server-response.js in Next's client
  // code); a 404 there forces a full page load instead of a client-side
  // navigation. The root payload docs/index.txt was once lost this way
  // and every demo login (which redirected to "/") hard-loaded, bounced
  // off the login gate, and looped back to /login forever.
  run("rsync", [
    "-a",
    "--delete",
    "--exclude=design-ref/",
    "--exclude=*.md",
    "--exclude=*.sql",
    "--exclude=.nojekyll",
    `${outDir}/`,
    `${docsDir}/`,
  ]);
  console.log(`Export copied to ${docsDir}`);

  // GitHub Pages runs Jekyll by default, and Jekyll ignores directories
  // starting with an underscore — including _next/, where all of the
  // demo's JS and CSS live. .nojekyll disables Jekyll so _next/ is
  // served. (Without it every script and stylesheet 404s on Pages.)
  const nojekyllPath = join(docsDir, ".nojekyll");
  if (!existsSync(nojekyllPath)) {
    writeFileSync(
      nojekyllPath,
      "# Disables Jekyll on GitHub Pages so the _next/ assets are served.\n",
    );
    console.log("Created docs/.nojekyll");
  }
} finally {
  // Always restore the real pages, even if the build failed.
  // Stripped files first, swapped pages last — the swap backups own
  // login/register, so they win if a file ever appears in both lists.
  for (const [backupPath, realPath] of stripped) {
    if (existsSync(backupPath)) cpSync(backupPath, realPath);
  }
  for (const [real] of pages) {
    const realPath = join(root, real);
    const backupPath = join(tmpDir, real.replaceAll("/", "_"));
    if (existsSync(backupPath)) cpSync(backupPath, realPath);
  }
  rmSync(tmpDir, { recursive: true, force: true });
  console.log("Real login/register pages and `instant` lines restored.");
}

// Generate every raster icon from public/logo.svg (geometric D,
// variant A) at build time. PNG/ICO binaries cannot travel through
// the text-only push path, so CI regenerates them from the SVG
// source on every build; locally generated copies are gitignored
// outputs of this script. Uses sharp, already present as Next's
// image dependency (no new dependency).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(join(root, "public/logo.svg"));
// Maskable: full-bleed violet, mark well inside the safe zone.
// Android also derives the PWA splash from this icon, so the mark
// sits at ~47% of the canvas height (Instagram-like proportion)
// instead of filling the screen edge to edge.
const maskableSvg = Buffer.from(
  svg.toString().replace('rx="22"', 'rx="0"').replace(
    '<mask', '<g transform="translate(17 17) scale(0.66)"><mask',
  ).replace('</svg>', '</g></svg>'),
);
// Apple touch startup images: quiet field matching the app
// background, modest centered tile + wordmark, light and dark.
const markInner = svg.toString()
  .replace(/<svg[^>]*>/, "").replace("</svg>", "");
const splashSvg = (w, h, dark) => {
  const tile = Math.round(Math.min(w, h) * 0.24);
  const x = Math.round((w - tile) / 2);
  const y = Math.round(h / 2 - tile * 0.72);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" fill="${dark ? "#0c0c0f" : "#fafafa"}"/>
<g transform="translate(${x} ${y}) scale(${tile / 100})">${markInner}</g>
<text x="${w / 2}" y="${y + tile + Math.round(tile * 0.42)}" font-family="Inter, Arial, sans-serif" font-size="${Math.round(tile * 0.27)}" font-weight="700" fill="${dark ? "#f4f4f6" : "#17171c"}" text-anchor="middle">Dixlen</text>
</svg>`);
};
export const APPLE_SPLASH_SIZES = [
  [1290, 2796], [1179, 2556], [1170, 2532], [1242, 2688],
  [828, 1792], [750, 1334], [1536, 2048], [1668, 2388], [2048, 2732],
];
// OG card: violet field, centered mark, wordmark text.
const ogSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#615DFA"/>
<g transform="translate(440 95) scale(3.2)">${svg.toString().replace(/<svg[^>]*>/, "").replace("</svg>", "").replace('<rect width="100" height="100" rx="22" fill="#615DFA"/>', "")}</g>
<text x="600" y="540" font-family="Inter, Arial, sans-serif" font-size="72" font-weight="800" fill="#ffffff" text-anchor="middle">Dixlen</text>
</svg>`);

const png = (src, size) =>
  sharp(src, { density: 384 }).resize(size, size).png().toBuffer();

mkdirSync(join(root, "public/icons"), { recursive: true });
const jobs = [
  ["public/icons/icon-16.png", svg, 16],
  ["public/icons/icon-32.png", svg, 32],
  ["public/icons/icon-48.png", svg, 48],
  ["public/icons/apple-touch-icon.png", svg, 180],
  ["public/icons/icon-192.png", svg, 192],
  ["public/icons/icon-512.png", svg, 512],
  ["public/icons/icon-maskable-192.png", maskableSvg, 192],
  ["public/icons/icon-maskable-512.png", maskableSvg, 512],
  ["app/apple-icon.png", svg, 180],
];
for (const [rel, src, size] of jobs) {
  writeFileSync(join(root, rel), await png(src, size));
}
// favicon.ico: PNG-in-ICO with 16/32/48 entries.
const icoPngs = await Promise.all([16, 32, 48].map((s) => png(svg, s)));
const header = Buffer.alloc(6 + 16 * icoPngs.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoPngs.length, 4);
let offset = header.length;
icoPngs.forEach((buf, i) => {
  const size = [16, 32, 48][i];
  const e = 6 + 16 * i;
  header[e] = size; header[e + 1] = size;
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(buf.length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += buf.length;
});
writeFileSync(join(root, "app/favicon.ico"), Buffer.concat([header, ...icoPngs]));
mkdirSync(join(root, "public/splash"), { recursive: true });
for (const [w, h] of APPLE_SPLASH_SIZES) {
  for (const dark of [false, true]) {
    writeFileSync(
      join(root, `public/splash/apple-${w}x${h}${dark ? "-dark" : ""}.png`),
      await sharp(splashSvg(w, h, dark)).png().toBuffer(),
    );
  }
}
writeFileSync(join(root, "public/og-image.png"),
  await sharp(ogSvg).resize(1200, 630).png().toBuffer());
console.log("Icons generated from public/logo.svg");

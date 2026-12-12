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
// Maskable: full-bleed violet with the mark inside the safe zone.
const maskableSvg = Buffer.from(
  svg.toString().replace('rx="22"', 'rx="0"').replace(
    '<mask', '<g transform="translate(10 10) scale(0.8)"><mask',
  ).replace('</svg>', '</g></svg>'),
);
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
writeFileSync(join(root, "public/og-image.png"),
  await sharp(ogSvg).resize(1200, 630).png().toBuffer());
console.log("Icons generated from public/logo.svg");

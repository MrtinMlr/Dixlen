// Shared bits for the demo-only sections (marketplace, badges, quests,
// ranks, credits, events, streams, blog, forum threads).
//
// These sections have no backend yet, so in the normal app they render
// an honest "not open yet" state. In the demo they render the mock
// world from lib/demo-data.ts.
import Link from "next/link";

// The shared quiet page header lives in ./PageBanner.
export { PageBanner } from "./PageBanner";

export function NotOpenYet({ title, text }: { title: string; text: string }) {
  return (
    <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
      <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">{title}</h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {text}
      </p>
      <Link href="/" className="dx-btn dx-btn-primary mt-6">
        Back to the feed
      </Link>
    </div>
  );
}

// Solid, muted tile colours for product and stream placeholders, by
// key. Solid only: no gradient chrome. White initials and icons stay
// readable on every colour here. The export keeps its old name so
// existing callers (including search) do not change.
const TILE_COLORS = [
  "bg-[#45437f]",
  "bg-[#3f3f46]",
  "bg-[#475569]",
  "bg-[#5b21b6]",
  "bg-[#404040]",
  "bg-[#3730a3]",
];

export function gradientForKey(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

export function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

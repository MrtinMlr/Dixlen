// Shared bits for the demo-only sections (marketplace, badges, quests,
// ranks, credits, events, streams, blog, forum threads).
//
// These sections have no backend yet, so in the normal app they render
// an honest "not open yet" state — the same pattern the forums page
// already uses for its unavailable state. In the demo they render the
// mock world from lib/demo-data.ts.
import Link from "next/link";

export function PageBanner({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-vk-violet px-8 py-8">
      <div className="relative">
        <h1 className="text-2xl font-semibold text-white sm:text-4xl">{title}</h1>
        <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
          {subtitle}
        </p>
      </div>
    </section>
  );
}

export function NotOpenYet({
  title,
  text,
}: {
  title: string;
  text: string;
}) {
  return (
    <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        {title}
      </h1>
      <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
        {text}
      </p>
      <Link
        href="/"
        className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
      >
        Back to the feed
      </Link>
    </div>
  );
}

// Deterministic gradient for product/cover tiles, by key. Same family
// as the Avatar gradients — brand colors only, no photos needed.
const TILE_GRADIENTS = [
  "from-violet-500 to-cyan-400",
  "from-indigo-500 to-cyan-400",
  "from-fuchsia-500 to-violet-500",
  "from-amber-500 to-rose-500",
  "from-sky-500 to-emerald-500",
  "from-rose-500 to-orange-500",
];

export function gradientForKey(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return TILE_GRADIENTS[h % TILE_GRADIENTS.length];
}

export function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

// Built-in GIF set for the chat GIF picker.
//
// No hotlinked GIF CDN (expiring/signed URLs die in history) and no
// fake search: these are small animated artworks generated locally
// as animated SVG data URIs, labelled "Built-in" in the picker.
// On the wire a built-in travels as `dixlen-gif:<id>` in media_url
// (and in POST /me/gifs when saved), so message history never
// carries a giant data URI and every client resolves it locally.
// GIFs received from elsewhere keep their real https media_url and
// can be saved as-is.

export interface BuiltinGif {
  id: string;
  label: string;
  emoji: string;
  /** Two-stop gradient behind the emoji. */
  from: string;
  to: string;
  /** SMIL animation kind. */
  motion: "bounce" | "pulse" | "spin" | "wave";
}

export const BUILTIN_GIFS: BuiltinGif[] = [
  { id: "fire", label: "Fire", emoji: "🔥", from: "#f97316", to: "#dc2626", motion: "pulse" },
  { id: "heart", label: "Love", emoji: "❤️", from: "#ec4899", to: "#be123c", motion: "pulse" },
  { id: "laugh", label: "Laughing", emoji: "😂", from: "#facc15", to: "#f59e0b", motion: "bounce" },
  { id: "party", label: "Party", emoji: "🥳", from: "#a855f7", to: "#615dfa", motion: "bounce" },
  { id: "clap", label: "Clapping", emoji: "👏", from: "#38bdf8", to: "#2563eb", motion: "wave" },
  { id: "thumbs", label: "Thumbs up", emoji: "👍", from: "#34d399", to: "#059669", motion: "bounce" },
  { id: "mindblown", label: "Mind blown", emoji: "🤯", from: "#fb7185", to: "#7c3aed", motion: "pulse" },
  { id: "eyes", label: "Eyes", emoji: "👀", from: "#e2e8f0", to: "#94a3b8", motion: "wave" },
  { id: "rocket", label: "Rocket", emoji: "🚀", from: "#312e81", to: "#615dfa", motion: "bounce" },
  { id: "star", label: "Star", emoji: "⭐", from: "#fde68a", to: "#f59e0b", motion: "spin" },
  { id: "rainbow", label: "Rainbow", emoji: "🌈", from: "#67e8f9", to: "#a78bfa", motion: "wave" },
  { id: "coffee", label: "Coffee", emoji: "☕", from: "#d6a05a", to: "#92400e", motion: "pulse" },
  { id: "cat", label: "Cat", emoji: "🐱", from: "#fda4af", to: "#f43f5e", motion: "bounce" },
  { id: "dog", label: "Dog", emoji: "🐶", from: "#fcd34d", to: "#d97706", motion: "bounce" },
  { id: "wave", label: "Wave hello", emoji: "👋", from: "#5eead4", to: "#0d9488", motion: "wave" },
  { id: "hundred", label: "100", emoji: "💯", from: "#f87171", to: "#991b1b", motion: "pulse" },
  { id: "sleepy", label: "Sleepy", emoji: "😴", from: "#1e3a8a", to: "#615dfa", motion: "pulse" },
  { id: "cool", label: "Cool", emoji: "😎", from: "#0ea5e9", to: "#1d4ed8", motion: "wave" },
];

export const builtinGifUrl = (id: string) => `dixlen-gif:${id}`;

const MOTION: Record<BuiltinGif["motion"], string> = {
  bounce:
    '<animateTransform attributeName="transform" type="translate" values="0 6;0 -14;0 6" dur="0.9s" repeatCount="indefinite"/>',
  pulse:
    '<animateTransform attributeName="transform" type="scale" values="1;1.18;1" dur="0.8s" repeatCount="indefinite" additive="sum"/>',
  spin:
    '<animateTransform attributeName="transform" type="rotate" values="0;360" dur="2.4s" repeatCount="indefinite" additive="sum"/>',
  wave:
    '<animateTransform attributeName="transform" type="rotate" values="-12;12;-12" dur="0.7s" repeatCount="indefinite" additive="sum"/>',
};

/** Animated artwork for a built-in GIF, as a data URI for <img>. */
export function builtinGifArt(gif: BuiltinGif): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${gif.from}"/><stop offset="1" stop-color="${gif.to}"/>` +
    `</linearGradient></defs>` +
    `<rect width="320" height="240" fill="url(#g)"/>` +
    `<g transform="translate(160 128)"><g>${MOTION[gif.motion]}` +
    `<text x="0" y="42" font-size="110" text-anchor="middle">${gif.emoji}</text>` +
    `</g></g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Resolve a GIF message/saved url to something an <img> can show:
 * built-in ids become local animated art, real urls pass through.
 */
export function resolveGifUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("dixlen-gif:")) {
    const gif = BUILTIN_GIFS.find((g) => g.id === url.slice("dixlen-gif:".length));
    return gif ? builtinGifArt(gif) : null;
  }
  return url;
}

export function gifLabel(url: string | null | undefined): string {
  if (url?.startsWith("dixlen-gif:")) {
    const gif = BUILTIN_GIFS.find((g) => g.id === url.slice("dixlen-gif:".length));
    if (gif) return `${gif.emoji} GIF`;
  }
  return "GIF";
}

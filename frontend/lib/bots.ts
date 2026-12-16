// AI bot profiles (Martin, 2026-12-12): /@claude and friends render
// a real profile page — logo avatar, name, bio, AI badge, Message
// button into the bot DM. The backend user (is_bot + bio) is the
// source of truth when it answers; this table is the defensive
// fallback so the profile still renders honestly if the backend
// profile endpoint is not deployed yet, and it supplies the avatar
// artwork: Claude and ChatGPT have real brand assets in the repo
// (public/ai/*.svg, already used by the chat list); the rest get a
// polished initial-letter disc in a brand-ish colour. No hotlinked
// logos, no logo artwork redrawn from memory.

export interface AiBot {
  username: string;
  name: string;
  bio: string;
  /** Repo asset path, when one exists. */
  logo?: string;
  /** Initial-letter disc colour when there is no asset. */
  disc?: string;
  initial?: string;
  /**
   * "ai" chats wait on a provider key; "tool" bots do real work on
   * the device (Gif converts video to GIF in the browser, see
   * lib/gif-bot.ts) and must never be labelled "not connected".
   */
  kind?: "ai" | "tool";
  /** One-line job description for suggestion/search rows. */
  tagline?: string;
}

/** The video-to-GIF tool bot (lib/gif-bot.ts owns its behaviour). */
export const GIF_BOT_USERNAME = "gif";
export const STICKER_BOT_USERNAME = "sticker";
export function isStickerBotUsername(username: string | null | undefined): boolean {
  return typeof username === "string" && username.trim().toLowerCase().replace(/^@/, "") === STICKER_BOT_USERNAME;
}

export function isGifBotUsername(
  username: string | null | undefined,
): boolean {
  return (
    typeof username === "string" &&
    username.trim().toLowerCase().replace(/^@/, "") === GIF_BOT_USERNAME
  );
}

export const AI_BOTS: AiBot[] = [
  {
    username: "claude",
    name: "Claude",
    bio: "AI assistant by Anthropic. Ask me anything in messages.",
    logo: "/ai/claude.svg",
  },
  {
    username: "chatgpt",
    name: "ChatGPT",
    bio: "AI assistant by OpenAI. Ask me anything in messages.",
    logo: "/ai/chatgpt.svg",
  },
  {
    username: "deepseek",
    name: "DeepSeek",
    bio: "AI assistant by DeepSeek. Ask me anything in messages.",
    disc: "#4d6bfe",
    initial: "D",
  },
  {
    username: "gemini",
    name: "Gemini",
    bio: "AI assistant by Google. Ask me anything in messages.",
    disc: "#1b7fdb",
    initial: "G",
  },
  {
    username: "grok",
    name: "Grok",
    bio: "AI assistant by xAI. Ask me anything in messages.",
    disc: "#17171c",
    initial: "G",
  },
  {
    // Tool bot, not an AI chat: send it a video in messages and it
    // replies with a GIF made on your device (lib/gif-bot.ts).
    username: GIF_BOT_USERNAME,
    name: "Gif",
    bio: "Send me a video and I will turn it into a GIF you can save and use in any chat. Conversion happens on your device.",
    disc: "#9333ea",
    initial: "GIF",
    kind: "tool",
    tagline: "Send a video, get a GIF",
  },
  {
    username: STICKER_BOT_USERNAME,
    name: "Sticker",
    bio: "Send me a photo and I will turn it into a sticker. Save it, build packs and share them.",
    disc: "#0ea5e9",
    initial: "ST",
    kind: "tool",
    tagline: "Send a photo, get a sticker",
  },
];

export function botForUsername(username: string): AiBot | null {
  const name = username.trim().toLowerCase().replace(/^@/, "");
  return AI_BOTS.find((b) => b.username === name) ?? null;
}

/**
 * Known bots matching a people search, for surfaces whose server
 * search filters bots out (or has not seeded one yet): searching
 * "gif" or "video" must still find the Gif bot. Matched on
 * username, name and tagline so the job is discoverable too.
 */
export function botMatchesQuery(query: string): AiBot[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  return AI_BOTS.filter(
    (b) =>
      b.username.includes(q) ||
      b.name.toLowerCase().includes(q) ||
      (b.tagline?.toLowerCase().includes(q) ?? false),
  );
}

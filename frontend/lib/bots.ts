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
];

export function botForUsername(username: string): AiBot | null {
  const name = username.trim().toLowerCase().replace(/^@/, "");
  return AI_BOTS.find((b) => b.username === name) ?? null;
}

"use client";

// Polished AI bot avatar: real logo asset on a light disc when the
// repo has one (Claude, ChatGPT), otherwise an initial-letter disc
// in a brand-ish colour with a soft ring. Used by bot profiles and
// search rows; sizes match the Avatar component's scale roughly.

import { assetUrl } from "./asset";
import { botForUsername } from "./bots";

export function BotAvatar({
  username,
  size = 44,
}: {
  username: string;
  size?: number;
}) {
  const bot = botForUsername(username);
  const style = { width: size, height: size };
  if (bot?.logo) {
    return (
      <span
        style={style}
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-black/10 dark:ring-white/15"
        aria-hidden="true"
      >
        <img
          src={assetUrl(bot.logo)}
          alt=""
          className="h-[72%] w-[72%] object-contain"
        />
      </span>
    );
  }
  return (
    <span
      style={{ ...style, backgroundColor: bot?.disc ?? "#615dfa" }}
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-1 ring-black/10 dark:ring-white/15"
      aria-hidden="true"
    >
      <span style={{ fontSize: Math.round(size * 0.42) }}>
        {bot?.initial ?? username.charAt(0).toUpperCase()}
      </span>
    </span>
  );
}

export function AiBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-vk-violet px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
      AI
    </span>
  );
}

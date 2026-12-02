import { assetUrl } from "./asset";

// Real 1.3.0 theme artwork for the demo world's badges and quests.
// The template ships 24 badge PNGs (82x90, blue hexes) and 13 quest
// medals (46x46). Each demo badge/quest maps to the closest real art;
// locked quests (done = 0) show the grey medal, like the template's
// Quests widget.
//
// Every URL goes through assetUrl(): the demo lives under the /Dixlen
// basePath on GitHub Pages, where a bare "/vk/..." would 404 (see
// lib/asset.ts). In the normal build assetUrl() is the identity
// function, so these are unchanged there.

const BADGE_ART: Record<string, string> = {
  "first-post": "Bronze User.png",
  "century-club": "Gold Cup.png",
  "profile-complete": "Silver User.png",
  "stream-verified": "Platinum User.png",
  "group-explorer": "Peoples Person.png",
  "social-butterfly": "Interests Cultivator.png",
  "daily-streak": "Quest Conqueror.png",
  "conversation-starter": "Peoples Person.png",
  pollster: "Phantom Poster.png",
  shopkeeper: "Credits Tycoon.png",
  "quest-master": "Ranks Overlord.png",
};

const QUEST_ART: Record<string, string> = {
  q1: "Gold Quest Medal.png",
  q2: "Cyan Quest Medal.png",
  q3: "Purple Quest Medal.png",
  q4: "Orange Quest Medal.png",
  q5: "Green Quest Medal.png",
  q6: "Blue Quest Medal.png",
  q7: "Pink Quest Medal.png",
  q8: "Grey Quest Medal.png",
};

export function badgeArt(id: string): string {
  return assetUrl(encodeURI(`/vk/badges/${BADGE_ART[id] ?? "Bronze User.png"}`));
}

export function questArt(id: string, done: number): string {
  const file = done > 0 ? (QUEST_ART[id] ?? "Open Quest Medal.png") : "Grey Quest Medal.png";
  return assetUrl(encodeURI(`/vk/quests/${file}`));
}

// Rank shields 1-6 from the template; our ladder has 5 ranks, mapped
// in order (Newcomer 1 … Legend 5).
const RANK_ART: Record<string, string> = {
  Newcomer: "shield-1.png",
  Regular: "shield-2.png",
  Contributor: "shield-3.png",
  Veteran: "shield-4.png",
  Legend: "shield-5.png",
};

export function rankArt(name: string): string {
  return assetUrl(`/vk/ranks/${RANK_ART[name] ?? "shield-1.png"}`);
}

// Credits art: crystals, stones and tokens from the template.
export function creditArt(): string {
  return assetUrl("/vk/credits/crystal-blue-crystal.png");
}

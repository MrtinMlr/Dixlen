// Gamification + Phase-1 DM data (demo world).
//
// Everything new in the rebuild's chat and gamification layers lives
// here — the XP table, level privileges, weekly quests, streaks, Notes,
// presence, group DMs, message requests and per-group leaderboards —
// so components stay thin and the demo tables stay in one place.
// Base data (users, groups, members, badges, quests, conversations)
// still comes from lib/demo-data.ts; rank thresholds still come from
// lib/rank.ts (this module builds on it, it does not replace it).
//
// Chat preferences (pinned / archived / muted chats, custom folders,
// message settings, your Note, quest opt-ins, streak toggles) persist
// in localStorage under one key, so the demo remembers them across
// visits. Every read is window-guarded: the static export prerenders
// on the server, where localStorage does not exist.
import type { MessageView } from "./api";
import { DEMO_GROUP_MEMBERS, DEMO_GROUPS, demoAuthor } from "./demo-data";
import { RANKS } from "./rank";

// ---------------------------------------------------------------------
// XP — the table published in-app (see components/XpTable.tsx)
// ---------------------------------------------------------------------

export interface XpRule {
  action: string;
  xp: string;
  how: string;
}

// What earns XP. XP rewards what YOU do for the community — posting,
// thoughtful replies, helping in groups, welcoming newcomers, showing
// up. Likes you receive, followers and time spent earn nothing (see
// XP_NO_EARNS below).
export const XP_TABLE: XpRule[] = [
  {
    action: "Publish a post",
    xp: "+10",
    how: "Your first 3 posts a day count. After that, post because you want to, not for points.",
  },
  {
    action: "Write a thoughtful comment",
    xp: "+5",
    how: "A comment that starts a reply, or is marked helpful by the author. One-word comments earn nothing.",
  },
  {
    action: "Answer marked helpful in a group",
    xp: "+15",
    how: "When a group member marks your answer helpful.",
  },
  {
    action: "Welcome a new member",
    xp: "+10",
    how: "The first friendly reply to a newcomer's intro post in a group.",
  },
  {
    action: "Visit Dixlen",
    xp: "+5",
    how: "Once a day. Just showing up counts — once.",
  },
  {
    action: "Complete a weekly quest",
    xp: "+10–30",
    how: "Quest rewards vary. The reward itself is a badge or a profile decoration — the XP is on top.",
  },
];

// What never earns XP — stated in the app, not hidden in a help page.
export const XP_NO_EARNS: { action: string; why: string }[] = [
  { action: "Likes or reactions you receive", why: "XP is for what you do, not for applause." },
  { action: "Likes or reactions you give", why: "A tap is not a contribution." },
  { action: "Scrolling, watching, time spent", why: "Attention is not effort." },
  { action: "Follower or friend counts", why: "Popularity is not helpfulness." },
  { action: "Reposting the same post into many groups", why: "That is spam, and it earns nothing." },
];

// ---------------------------------------------------------------------
// Levels — privileges, never power (built on lib/rank.ts)
// ---------------------------------------------------------------------

export interface LevelPrivilege {
  level: number;
  rankName: string;
  minPoints: number;
  privileges: string[];
}

// NOTE (naming): the research calls levels 4–5 "Guide" and "Elder" and
// sketches "nominate a group topic" at level 8. The ladder in
// lib/rank.ts was renamed to match the research (Newcomer / Regular /
// Contributor / Guide / Elder, 2026-12-06 rebuild); the privilege
// mapping below follows the level numbers, not the names, and
// "nominate a group topic" is mapped to level 3.
const PRIVILEGES_BY_LEVEL: string[][] = [
  ["Post, comment and react", "Join groups and send DMs"],
  [
    "Pin up to 3 posts on your profile",
    "Start group DMs (up to 10 people)",
    "Save posts into named collections",
  ],
  ["Create a group", "Nominate a topic in a group you belong to"],
  ["Host a Live inside a group"],
  ["Custom profile theme", "Host a Live to all your followers"],
];

export const LEVEL_PRIVILEGES: LevelPrivilege[] = RANKS.map((r, i) => ({
  level: i + 1,
  rankName: r.name,
  minPoints: r.minPoints,
  privileges: PRIVILEGES_BY_LEVEL[i] ?? [],
}));

// ---------------------------------------------------------------------
// Tenure badges — membership length, 1 week → 1 year (YouTube's
// loyalty-badge idea, adapted: tenure is earned, never bought)
// ---------------------------------------------------------------------

export interface TenureStep {
  days: number;
  name: string;
  desc: string;
}

export const TENURE_STEPS: TenureStep[] = [
  { days: 7, name: "First Week", desc: "A member for one week" },
  { days: 30, name: "One Month", desc: "A member for one month" },
  { days: 90, name: "Seasoned Member", desc: "A member for three months" },
  { days: 180, name: "Half Year", desc: "A member for six months" },
  { days: 365, name: "One Year", desc: "A member for a full year" },
];

export function tenureBadgeForDays(days: number): TenureStep | null {
  let current: TenureStep | null = null;
  for (const step of TENURE_STEPS) {
    if (days >= step.days) current = step;
  }
  return current;
}

export function daysSince(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}

// Marina's membership length per group, in days (demo data — the
// tenure badge she shows inside each group grows with this).
export const DEMO_GROUP_TENURE: Record<string, number> = {
  "cosplayers-of-the-world": 210,
  "retro-gamers": 180,
  "indie-music-club": 95,
  "living-in-japan": 320,
  "street-artists": 40,
  "test-kitchen": 120,
};

// ---------------------------------------------------------------------
// Weekly quests — opt-in, community quests (Discord's model, without
// the sponsors). Reward is a badge or a profile decoration. Never
// cash, never loot-box randomness, never sponsored tasks.
// ---------------------------------------------------------------------

export interface WeeklyQuest {
  id: string;
  name: string;
  desc: string;
  done: number;
  target: number;
  rewardKind: "badge" | "decoration";
  rewardLabel: string;
  optedIn: boolean;
  weekLabel: string;
}

const QUEST_WEEK = "Week of Dec 1–7";

export const WEEKLY_QUESTS: WeeklyQuest[] = [
  {
    id: "wq-welcome",
    name: "Welcome wagon",
    desc: "Welcome 3 new members in groups you're in — a friendly first reply to their intro post.",
    done: 2,
    target: 3,
    rewardKind: "badge",
    rewardLabel: "Welcomer badge",
    optedIn: true,
    weekLabel: QUEST_WEEK,
  },
  {
    id: "wq-groups",
    name: "Two-group poster",
    desc: "Post in 2 different groups this week.",
    done: 1,
    target: 2,
    rewardKind: "decoration",
    rewardLabel: "Group regular profile frame",
    optedIn: true,
    weekLabel: QUEST_WEEK,
  },
  {
    id: "wq-save",
    name: "Careful collector",
    desc: "Save 5 posts to a collection.",
    done: 5,
    target: 5,
    rewardKind: "badge",
    rewardLabel: "Collector badge",
    optedIn: true,
    weekLabel: QUEST_WEEK,
  },
  {
    id: "wq-help",
    name: "Helpful hand",
    desc: "Get 2 of your answers marked helpful in a group.",
    done: 0,
    target: 2,
    rewardKind: "badge",
    rewardLabel: "Helpful badge",
    optedIn: false,
    weekLabel: QUEST_WEEK,
  },
];

// ---------------------------------------------------------------------
// Streaks — visit streak + DM streaks. Opt-in, pausable, one freeze
// allowed. Never a public "streak lost" shame state: a streak that
// ends simply stops showing.
// ---------------------------------------------------------------------

export interface VisitStreak {
  current: number;
  longest: number;
  freezeAvailable: boolean;
  freezeUsedAt: string | null;
}

export interface DmStreak {
  conversationId: string;
  friendUsername: string;
  days: number;
  freezeAvailable: boolean;
  freezeUsedAt: string | null;
  optedIn: boolean;
}

export const DEMO_VISIT_STREAK: VisitStreak = {
  current: 6,
  longest: 21,
  freezeAvailable: true,
  freezeUsedAt: null,
};

export const DEMO_DM_STREAKS: DmStreak[] = [
  {
    conversationId: "conv-neko",
    friendUsername: "neko",
    days: 12,
    freezeAvailable: false,
    freezeUsedAt: "2026-12-03",
    optedIn: true,
  },
  {
    conversationId: "conv-sarah",
    friendUsername: "sarah",
    days: 4,
    freezeAvailable: true,
    freezeUsedAt: null,
    optedIn: true,
  },
  {
    conversationId: "conv-dex",
    friendUsername: "dex",
    days: 0,
    freezeAvailable: true,
    freezeUsedAt: null,
    optedIn: false,
  },
];

export function dmStreakFor(conversationId: string): DmStreak | undefined {
  return DEMO_DM_STREAKS.find((s) => s.conversationId === conversationId);
}

// ---------------------------------------------------------------------
// Chat: Notes, presence, typing, group DMs, requests
// ---------------------------------------------------------------------

// Notes — a 60-character status at the top of the inbox (Instagram's
// Notes), expiring after 24 hours. Shown next to the friend's avatar;
// nothing longer than 60 characters is stored.
export interface ChatNote {
  username: string;
  text: string;
  /** Hours until the note expires. */
  expiresInHours: number;
}

export const DEMO_NOTES: ChatNote[] = [
  { username: "neko", text: "Streaming the new game tonight, 8pm", expiresInHours: 6 },
  { username: "sarah", text: "Walkthroughs won the poll — recording now", expiresInHours: 11 },
  { username: "dex", text: "New PB: 1:42:37. Next attempt Friday", expiresInHours: 14 },
  { username: "tim", text: "Shooting downtown Saturday, join me?", expiresInHours: 19 },
];

export const MY_NOTE_DEFAULT =
  "Sewing all weekend — send me your cosplay WIPs";

export const NOTE_MAX_LENGTH = 60;

// Presence (Discord's model): online / idle / busy / offline, shown
// as a dot on the avatar in the chat list and the thread header.
export type PresenceStatus = "online" | "idle" | "busy" | "offline";

export interface Presence {
  status: PresenceStatus;
  /** Human-readable "last seen" for offline/idle users. */
  lastSeen?: string;
}

export const DEMO_PRESENCE: Record<string, Presence> = {
  neko: { status: "online" },
  sarah: { status: "online" },
  dex: { status: "idle", lastSeen: "12m ago" },
  nick: { status: "busy" },
  bearded: { status: "offline", lastSeen: "2h ago" },
  tim: { status: "online" },
  goo: { status: "offline", lastSeen: "1d ago" },
  alice: { status: "idle", lastSeen: "40m ago" },
  bob: { status: "offline", lastSeen: "3d ago" },
};

export function presenceFor(username: string): Presence {
  return DEMO_PRESENCE[username] ?? { status: "offline" };
}

export function presenceLabel(p: Presence): string {
  switch (p.status) {
    case "online":
      return "Online";
    case "idle":
      return p.lastSeen ? `Idle — last seen ${p.lastSeen}` : "Idle";
    case "busy":
      return "Busy — replies later";
    case "offline":
      return p.lastSeen ? `Last seen ${p.lastSeen}` : "Offline";
  }
}

// Demo-only: in these 1:1 threads the other side "types" on a slow
// cycle, so the typing indicator can be seen. It is a demo simulation
// — no message arrives at the end of it.
export const DEMO_TYPING_CHATS: string[] = ["conv-neko"];

// ---------------------------------------------------------------------
// Group DMs — a DM with 2–9 friends (Discord's group DM, up to 10
// people). NOT a group chat: a group chat lives inside its group,
// this lives in Messages with the other DMs. The mock API in
// lib/demo-data.ts has no group-DM endpoint, so these threads render
// from here (see ThreadClient) and sending stays local to the demo.
// ---------------------------------------------------------------------

export interface GroupDmThread {
  id: string;
  title: string;
  members: string[];
  unread: number;
  muted: boolean;
  lastBody: string;
  lastAt: string;
  messages: MessageView[];
}

function gdmMsg(
  id: string,
  convId: string,
  senderUsername: string,
  body: string,
  createdAt: string,
): MessageView {
  const sender = demoAuthor(senderUsername);
  return {
    id,
    conversation_id: convId,
    sender_id: sender.id,
    sender,
    body,
    created_at: createdAt,
  };
}

export const DEMO_GROUP_DMS: GroupDmThread[] = [
  {
    id: "gdm-weekend-plans",
    title: "Weekend plans",
    members: ["neko", "sarah", "dex"],
    unread: 1,
    muted: false,
    lastBody: "Dex: I'm in if it's Saturday",
    lastAt: "2026-12-05T18:40:00Z",
    messages: [
      gdmMsg("m-wp1", "gdm-weekend-plans", "sarah", "Okay — Saturday. Sewing night or the arcade?", "2026-12-05T18:12:00Z"),
      gdmMsg("m-wp2", "gdm-weekend-plans", "neko", "Arcade first, sewing after. I need to test the new controller.", "2026-12-05T18:20:00Z"),
      gdmMsg("m-wp3", "gdm-weekend-plans", "marina", "Deal. I'll bring the armor set for photos after.", "2026-12-05T18:31:00Z"),
      gdmMsg("m-wp4", "gdm-weekend-plans", "dex", "I'm in if it's Saturday", "2026-12-05T18:40:00Z"),
    ],
  },
  {
    id: "gdm-speedrun-crew",
    title: "Speedrun crew",
    members: ["dex", "nick", "tim"],
    unread: 0,
    muted: false,
    lastBody: "Nick: PB attempts at 8?",
    lastAt: "2026-12-04T20:15:00Z",
    messages: [
      gdmMsg("m-sc1", "gdm-speedrun-crew", "dex", "New skip saves 40 seconds in world 3.", "2026-12-04T19:48:00Z"),
      gdmMsg("m-sc2", "gdm-speedrun-crew", "tim", "Frame-perfect on hardware, easy on emulator. Bring both.", "2026-12-04T20:02:00Z"),
      gdmMsg("m-sc3", "gdm-speedrun-crew", "nick", "PB attempts at 8?", "2026-12-04T20:15:00Z"),
    ],
  },
];

export function groupDmById(id: string): GroupDmThread | undefined {
  return DEMO_GROUP_DMS.find((t) => t.id === id);
}

// ---------------------------------------------------------------------
// Message requests + permission model (Pinterest's model: per sender
// group — Friends / Group members / Everyone — choose Inbox /
// Requests / Don't deliver. Requests is the default for strangers.)
// ---------------------------------------------------------------------

export interface MessageRequest {
  id: string;
  username: string;
  preview: string;
  at: string;
}

export const DEMO_MESSAGE_REQUESTS: MessageRequest[] = [
  {
    id: "req-alice",
    username: "alice",
    preview: "Hi! Loved your cosplay post — what fabric did you use for the armor?",
    at: "2026-12-05T10:20:00Z",
  },
  {
    id: "req-bob",
    username: "bob",
    preview: "Hey, are you selling the armor set from your last post?",
    at: "2026-12-04T15:02:00Z",
  },
];

export type MessageDelivery = "inbox" | "requests" | "blocked";

export interface MessageSettings {
  friends: MessageDelivery;
  groupMembers: MessageDelivery;
  everyone: MessageDelivery;
}

export const MESSAGE_DELIVERY_LABELS: Record<MessageDelivery, string> = {
  inbox: "Inbox",
  requests: "Requests",
  blocked: "Don't deliver",
};

export const MESSAGE_SENDER_GROUPS: {
  key: keyof MessageSettings;
  label: string;
  desc: string;
}[] = [
  {
    key: "friends",
    label: "Friends",
    desc: "People you follow.",
  },
  {
    key: "groupMembers",
    label: "Group members",
    desc: "People who share a group with you, but aren't your friends.",
  },
  {
    key: "everyone",
    label: "Everyone else",
    desc: "Strangers. Requests is the default — their first message waits for your yes.",
  },
];

// ---------------------------------------------------------------------
// Per-group leaderboards — top contributors THIS WEEK, per group
// only. There is deliberately no global leaderboard: global boards
// reward volume over quality and invite farming.
// ---------------------------------------------------------------------

export interface WeeklyContribution {
  username: string;
  xp: number;
  posts: number;
  helpful: number;
}

export const DEMO_WEEKLY_CONTRIBUTIONS: Record<string, WeeklyContribution[]> = {
  "cosplayers-of-the-world": [
    { username: "neko", xp: 85, posts: 4, helpful: 2 },
    { username: "marina", xp: 60, posts: 3, helpful: 1 },
    { username: "tim", xp: 40, posts: 2, helpful: 1 },
    { username: "sarah", xp: 35, posts: 2, helpful: 0 },
    { username: "goo", xp: 12, posts: 1, helpful: 0 },
  ],
  "retro-gamers": [
    { username: "dex", xp: 110, posts: 5, helpful: 3 },
    { username: "nick", xp: 45, posts: 2, helpful: 1 },
    { username: "tim", xp: 30, posts: 2, helpful: 0 },
    { username: "bearded", xp: 20, posts: 1, helpful: 0 },
  ],
  "indie-music-club": [
    { username: "sarah", xp: 70, posts: 3, helpful: 2 },
    { username: "marina", xp: 45, posts: 2, helpful: 1 },
    { username: "tim", xp: 25, posts: 1, helpful: 0 },
  ],
  "living-in-japan": [
    { username: "marina", xp: 55, posts: 3, helpful: 1 },
    { username: "neko", xp: 30, posts: 1, helpful: 1 },
    { username: "tim", xp: 15, posts: 1, helpful: 0 },
  ],
  "street-artists": [
    { username: "bearded", xp: 65, posts: 3, helpful: 1 },
    { username: "sarah", xp: 40, posts: 2, helpful: 1 },
    { username: "goo", xp: 10, posts: 1, helpful: 0 },
  ],
  "test-kitchen": [
    { username: "marina", xp: 50, posts: 2, helpful: 1 },
    { username: "nick", xp: 35, posts: 2, helpful: 0 },
    { username: "bearded", xp: 25, posts: 1, helpful: 1 },
  ],
};

export function weeklyLeaderboard(groupSlug: string): WeeklyContribution[] {
  return DEMO_WEEKLY_CONTRIBUTIONS[groupSlug] ?? [];
}

export function groupNameFor(slug: string): string | null {
  return DEMO_GROUPS.find((g) => g.slug === slug)?.name ?? null;
}

/** Members of a group (for the leaderboard fallback / member lists). */
export function groupMembersFor(slug: string): string[] {
  return (DEMO_GROUP_MEMBERS[slug] ?? []).map((m) => m.profile.username);
}

// ---------------------------------------------------------------------
// Chat preferences — localStorage-backed demo state
// ---------------------------------------------------------------------

export type ChatKind = "dm" | "group" | "channel" | "ai";

export interface ChatFolderDef {
  id: string;
  name: string;
  kinds: ChatKind[];
}

export interface ChatPrefs {
  pinned: string[];
  archived: string[];
  muted: string[];
  folders: ChatFolderDef[];
  settings: MessageSettings;
  myNote: string | null;
  weeklyQuestOptIn: Record<string, boolean>;
  streaksOptIn: boolean;
  visitStreakPaused: boolean;
}

const PREFS_KEY = "dixlen-chat-prefs-v1";

export const DEFAULT_CHAT_PREFS: ChatPrefs = {
  // Pinned chats sit on top of the list. The demo starts with the two
  // most active threads pinned.
  pinned: ["conv-neko", "group-cosplayers-of-the-world"],
  archived: [],
  // Muted threads already exist in the demo world (see
  // DEMO_CHAT_THREADS) — the prefs layer just makes the mute real.
  muted: ["group-living-in-japan", "channel-dixlen"],
  folders: [],
  settings: { friends: "inbox", groupMembers: "inbox", everyone: "requests" },
  myNote: null,
  weeklyQuestOptIn: {},
  streaksOptIn: true,
  visitStreakPaused: false,
};

export function loadChatPrefs(): ChatPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_CHAT_PREFS, settings: { ...DEFAULT_CHAT_PREFS.settings } };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return structuredClone(DEFAULT_CHAT_PREFS);
    const parsed = JSON.parse(raw) as Partial<ChatPrefs>;
    return {
      ...structuredClone(DEFAULT_CHAT_PREFS),
      ...parsed,
      settings: {
        ...DEFAULT_CHAT_PREFS.settings,
        ...(parsed.settings ?? {}),
      },
      weeklyQuestOptIn: {
        ...DEFAULT_CHAT_PREFS.weeklyQuestOptIn,
        ...(parsed.weeklyQuestOptIn ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_CHAT_PREFS);
  }
}

export function saveChatPrefs(prefs: ChatPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage full or blocked — the demo just forgets the preference.
  }
}

export function updateChatPrefs(
  update: (prefs: ChatPrefs) => ChatPrefs,
): ChatPrefs {
  const next = update(loadChatPrefs());
  saveChatPrefs(next);
  return next;
}

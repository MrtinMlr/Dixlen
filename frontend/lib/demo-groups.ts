// Groups v1 — demo data + model (Discord's architecture, Telegram's
// broadcast/discussion split; see the systems research, Synthesis §4).
//
// A Group is a persistent space with:
//   - an Announcements channel (admins only — Telegram's channel),
//   - topic channels (text + forum-style threaded topics — Discord),
//   - voice rooms (UI ONLY in the demo — no live call, ever),
//   - a member list grouped by role.
//
// This file extends the seed groups from lib/demo-data.ts (DEMO_GROUPS,
// DEMO_GROUP_MEMBERS, DEMO_TOPICS) with channels, roles, rules,
// join modes, moderation state and creation templates. It never edits
// demo-data.ts. In the normal build the real API has no channel/role
// endpoints yet, so GroupClient only uses this data in demo mode and
// falls back to the plain feed + members view otherwise.
import type { GroupMemberView, GroupView, PostView } from "./api";
import {
  DEMO_FOLLOWING,
  DEMO_GROUPS,
  DEMO_GROUP_MEMBERS,
  DEMO_POSTS,
  DEMO_TOPICS,
  demoProfile,
} from "./demo-data";

// ---------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------

export type GroupChannelKind =
  | "announcements"
  | "text"
  | "forum"
  | "voice";

export interface GroupChannel {
  id: string;
  groupSlug: string;
  name: string;
  kind: GroupChannelKind;
  description: string;
  /** Slow mode, in seconds (0 = off). Telegram/Discord moderation. */
  slowModeSeconds: number;
  /** Forum channels: how many open topics live here. */
  topicCount?: number;
  /** Voice rooms (demo preview): how many members are in the room. */
  inVoice?: number;
  /** Members-only channel — non-members see the name, not the content. */
  locked?: boolean;
}

function ch(
  groupSlug: string,
  id: string,
  name: string,
  kind: GroupChannelKind,
  description: string,
  extra: Partial<GroupChannel> = {},
): GroupChannel {
  return {
    id,
    groupSlug,
    name,
    kind,
    description,
    slowModeSeconds: 0,
    ...extra,
  };
}

// ---------------------------------------------------------------------
// Roles (Discord's 4 layers + self-assignable + earned)
// ---------------------------------------------------------------------

export type GroupRoleId = "owner" | "admin" | "moderator" | "member";

export interface GroupRole {
  id: GroupRoleId;
  name: string;
  /** Role colour, shown on the member's name + in the role list. */
  color: string;
  description: string;
  permissions: string[];
}

export const GROUP_ROLES: GroupRole[] = [
  {
    id: "owner",
    name: "Owner",
    color: "#f9515c",
    description: "Started the group. Can do everything, including deleting it.",
    permissions: ["Everything", "Delete the group"],
  },
  {
    id: "admin",
    name: "Admin",
    color: "#615dfa",
    description: "Runs the group day to day: channels, roles, settings.",
    permissions: ["Manage channels", "Manage roles", "Manage members", "Post announcements"],
  },
  {
    id: "moderator",
    name: "Moderator",
    color: "#23d2e2",
    description: "Keeps the conversation healthy: slow mode, reports, pins.",
    permissions: ["Slow mode", "Handle reports", "Pin messages", "Remove messages"],
  },
  {
    id: "member",
    name: "Member",
    color: "#8f91ac",
    description: "Can post, reply and react in the group's channels.",
    permissions: ["Post in channels", "React", "Start topics"],
  },
];

export interface InterestRole {
  id: string;
  label: string;
  color: string;
}

export interface EarnedRole {
  id: string;
  label: string;
  description: string;
}

/** Earned roles — status for sticking around and helping, not power. */
export const GROUP_EARNED_ROLES: EarnedRole[] = [
  { id: "founder", label: "Founder", description: "Started this group." },
  { id: "regular", label: "Regular", description: "Active here for 30 days." },
  {
    id: "helpful",
    label: "Helpful Hand",
    description: "10 answers marked helpful by other members.",
  },
  { id: "og", label: "OG", description: "Joined in the group's first month." },
];

// ---------------------------------------------------------------------
// Rules, moderation, visibility, join modes
// ---------------------------------------------------------------------

/** Visibility is a per-group setting — NEVER public-by-default to
    non-members (X's Communities mistake). Hidden groups are only
    reachable by invite link. */
export type GroupVisibility = "public" | "members-only" | "hidden";

/** Join modes: open / request-to-join (admin approves) / invite link. */
export type GroupJoinMode = "open" | "request" | "invite";

export interface GroupRule {
  id: string;
  title: string;
  detail: string;
}

export interface GroupPinned {
  id: string;
  author: string;
  body: string;
  created_at: string;
}

export interface GroupModLogEntry {
  id: string;
  action: string;
  actor: string;
  target?: string;
  created_at: string;
  note?: string;
}

export interface GroupReport {
  id: string;
  reporter: string;
  target: string;
  reason: string;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
}

export interface GroupDetailMember {
  profile: GroupMemberView["profile"];
  role: GroupRoleId;
  interestRoles: string[];
  earnedRoles: string[];
}

export interface GroupDetail {
  group: GroupView;
  visibility: GroupVisibility;
  joinMode: GroupJoinMode;
  /** Invite link code, e.g. dixlen.com/g/cosplay — shown for invite
      groups, copyable for any group by its admins. */
  inviteCode: string;
  channels: GroupChannel[];
  roles: GroupRole[];
  /** Self-assignable interest roles — picked at join, before posting. */
  interestRoles: InterestRole[];
  earnedRoles: EarnedRole[];
  /** Up to 10 rules, shown at join (Rules Screening). */
  rules: GroupRule[];
  membersByRole: GroupDetailMember[];
  pinned: GroupPinned[];
  auditLog: GroupModLogEntry[];
  reports: GroupReport[];
  /** Keyword AutoMod: messages containing these are held for review. */
  automodKeywords: string[];
}

// ---------------------------------------------------------------------
// Seed data — one detail record per demo group
// ---------------------------------------------------------------------

interface SeedConfig {
  visibility: GroupVisibility;
  joinMode: GroupJoinMode;
  channels: GroupChannel[];
  interestRoles: InterestRole[];
  rules: GroupRule[];
  pinned: GroupPinned[];
  auditLog: GroupModLogEntry[];
  reports: GroupReport[];
  automodKeywords: string[];
}

function rules(
  list: [string, string][],
): GroupRule[] {
  return list.map(([title, detail], i) => ({
    id: `rule-${i + 1}`,
    title,
    detail,
  }));
}

const SEED_CONFIG: Record<string, SeedConfig> = {
  "cosplayers-of-the-world": {
    visibility: "public",
    joinMode: "open",
    channels: [
      ch("cosplayers-of-the-world", "announcements", "announcements", "announcements", "News from the admins — sewing nights, conventions, group shoots.", { slowModeSeconds: 0 }),
      ch("cosplayers-of-the-world", "general", "general", "text", "Anything cosplay — say hello here first.", { slowModeSeconds: 0 }),
      ch("cosplayers-of-the-world", "introductions", "introductions", "text", "New here? Tell us what you make and what you're working on.", { slowModeSeconds: 0 }),
      ch("cosplayers-of-the-world", "costume-help", "costume-help", "forum", "One topic per question — foam, fabric, wigs, props.", { topicCount: 2 }),
      ch("cosplayers-of-the-world", "fabric-materials", "fabric-and-materials", "text", "Where to buy, what to avoid, and what actually works.", { slowModeSeconds: 0 }),
      ch("cosplayers-of-the-world", "convention-photos", "convention-photos", "text", "Shots from the floor — group photos, details, behind the scenes.", { slowModeSeconds: 0 }),
      ch("cosplayers-of-the-world", "sewing-night", "sewing-night", "voice", "Friday sewing table — bring whatever you're working on.", { inVoice: 3 }),
      ch("cosplayers-of-the-world", "backstage", "backstage", "voice", "Quiet room for planning shoots and panels.", { inVoice: 0 }),
    ],
    interestRoles: [
      { id: "foam", label: "Foam Smith", color: "#615dfa" },
      { id: "sewing", label: "Sewing Circle", color: "#23d2e2" },
      { id: "photo", label: "Photographer", color: "#f8468d" },
      { id: "con-goer", label: "Convention Goer", color: "#ff7a51" },
    ],
    rules: rules([
      ["Be kind", "No mocking anyone's costume, body or skill level. First cosplay or fiftieth — same respect."],
      ["Credit the maker", "Repost someone else's work only with their name attached."],
      ["No spam", "One showcase post per costume, please — put the rest in a thread."],
      ["Keep it safe for work", "Cosplay can be bold, but keep explicit content out of the public channels."],
      ["Ask before DMs", "Don't cold-DM members about commissions. Post in the group first."],
    ]),
    pinned: [
      {
        id: "pin-cos-1",
        author: "neko",
        body: "Sewing night is on for Friday — bring whatever you're working on. Heat guns provided, snacks appreciated.",
        created_at: "2026-12-05T07:10:00Z",
      },
    ],
    auditLog: [
      { id: "log-cos-1", action: "Pinned a message", actor: "neko", target: "Sewing night announcement", created_at: "2026-12-05T07:12:00Z" },
      { id: "log-cos-2", action: "Gave the Moderator role", actor: "neko", target: "marina", created_at: "2026-11-20T10:00:00Z" },
      { id: "log-cos-3", action: "Turned on slow mode (30s)", actor: "marina", target: "#general", created_at: "2026-12-01T18:00:00Z", note: "Convention weekend — the chat was moving too fast to read." },
    ],
    reports: [
      { id: "rep-cos-1", reporter: "goo", target: "A reposted photo without credit", reason: "Missing credit", status: "open", created_at: "2026-12-04T11:20:00Z" },
    ],
    automodKeywords: ["free coins", "crypto doubling", "buy followers"],
  },
  "retro-gamers": {
    visibility: "public",
    joinMode: "open",
    channels: [
      ch("retro-gamers", "announcements", "announcements", "announcements", "Marathons, tournaments and group events.", { slowModeSeconds: 0 }),
      ch("retro-gamers", "general", "general", "text", "Old consoles, old cartridges, new high scores.", { slowModeSeconds: 0 }),
      ch("retro-gamers", "speedrun-routes", "speedrun-routes", "forum", "One topic per route or skip — with proof.", { topicCount: 1 }),
      ch("retro-gamers", "high-scores", "high-scores", "text", "Post your best. Screenshot or it didn't happen.", { slowModeSeconds: 0 }),
      ch("retro-gamers", "hardware-corner", "hardware-corner", "text", "Repairs, mods, CRTs and the eternal capacitor question.", { slowModeSeconds: 0 }),
      ch("retro-gamers", "marathon-planning", "marathon-planning", "text", "Planning the December speedrun marathon.", { slowModeSeconds: 0, locked: true }),
      ch("retro-gamers", "game-night", "game-night", "voice", "Friday night lobby — pick a game, join the voice room.", { inVoice: 2 }),
      ch("retro-gamers", "speedrun-practice", "speedrun-practice", "voice", "Quiet practice room. Timer on, mic optional.", { inVoice: 1 }),
    ],
    interestRoles: [
      { id: "speedrunner", label: "Speedrunner", color: "#615dfa" },
      { id: "collector", label: "Collector", color: "#23d2e2" },
      { id: "modder", label: "Hardware Modder", color: "#ff7a51" },
      { id: "marathon", label: "Marathon Runner", color: "#f8468d" },
    ],
    rules: rules([
      ["Proof or it didn't happen", "High-score claims need a photo or video."],
      ["Hardware rules are marathon rules", "If a skip only works on emulator, say so — don't present it as a hardware run."],
      ["No spoilers without a warning", "Some of us are playing these for the first time, thirty years late."],
      ["Keep trading in the trading thread", "Sales and swaps go in #hardware-corner, nowhere else."],
    ]),
    pinned: [
      {
        id: "pin-retro-1",
        author: "dex",
        body: "Retro Speedrun Marathon: Saturday 19 December, 12:00 PM. Twelve hours, six games. Sign up in #marathon-planning.",
        created_at: "2026-12-05T09:30:00Z",
      },
    ],
    auditLog: [
      { id: "log-retro-1", action: "Pinned a message", actor: "dex", target: "Marathon announcement", created_at: "2026-12-05T09:32:00Z" },
      { id: "log-retro-2", action: "Removed a message", actor: "dex", target: "Unverified high-score claim", created_at: "2026-12-02T15:40:00Z", note: "No proof attached — asked the member to repost with a screenshot." },
    ],
    reports: [
      { id: "rep-retro-1", reporter: "nick", target: "A high-score post with no proof", reason: "Breaks the proof rule", status: "resolved", created_at: "2026-12-02T15:30:00Z" },
    ],
    automodKeywords: ["free coins", "cheap followers"],
  },
  "indie-music-club": {
    visibility: "public",
    joinMode: "request",
    channels: [
      ch("indie-music-club", "announcements", "announcements", "announcements", "Listening parties, club picks and event dates.", { slowModeSeconds: 0 }),
      ch("indie-music-club", "general", "general", "text", "What are you listening to right now?", { slowModeSeconds: 0 }),
      ch("indie-music-club", "playlist-share", "playlist-share", "forum", "One topic per playlist — December thread is open.", { topicCount: 1 }),
      ch("indie-music-club", "new-releases", "new-releases", "text", "New tracks, EPs and albums from small artists.", { slowModeSeconds: 0 }),
      ch("indie-music-club", "feedback-corner", "feedback-corner", "text", "Post your own track and get honest, kind feedback.", { slowModeSeconds: 60 }),
      ch("indie-music-club", "listening-party", "listening-party", "voice", "We press play together. Next party: 12 December, 7 PM.", { inVoice: 4 }),
      ch("indie-music-club", "open-mic", "open-mic", "voice", "Play something live — one song per person, then pass the mic.", { inVoice: 0 }),
    ],
    interestRoles: [
      { id: "maker", label: "Music Maker", color: "#615dfa" },
      { id: "listener", label: "Deep Listener", color: "#23d2e2" },
      { id: "dj", label: "Playlist DJ", color: "#f8468d" },
    ],
    rules: rules([
      ["Small artists only in #new-releases", "Under 100k listeners — this club is for the undiscovered."],
      ["Feedback is kind and specific", "\"This is bad\" helps nobody. Say what you heard and what could change."],
      ["One self-promo post a week", "Your music matters — spamming it doesn't make it matter more."],
      ["No AI-generated tracks without a label", "Say so in the post if a track is AI-made."],
    ]),
    pinned: [
      {
        id: "pin-indie-1",
        author: "sarah",
        body: "December playlist thread is open — one rule: at least one track has to be from a band with fewer than 1,000 listeners.",
        created_at: "2026-12-04T20:10:00Z",
      },
    ],
    auditLog: [
      { id: "log-indie-1", action: "Approved 2 join requests", actor: "sarah", created_at: "2026-12-03T09:00:00Z" },
      { id: "log-indie-2", action: "Turned on slow mode (60s)", actor: "sarah", target: "#feedback-corner", created_at: "2026-12-01T12:00:00Z", note: "So every track gets a real listen before the next one lands." },
    ],
    reports: [],
    automodKeywords: ["buy streams", "playlist placement $"],
  },
  "living-in-japan": {
    visibility: "public",
    joinMode: "open",
    channels: [
      ch("living-in-japan", "announcements", "announcements", "announcements", "Meetups, group trips and admin news.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "general", "general", "text", "Life in Japan — the good, the confusing, the funny.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "tips-and-guides", "tips-and-guides", "text", "Visas, apartments, banks, city hall — the practical stuff.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "food-and-drink", "food-and-drink", "text", "Konbini rankings, restaurant finds, recipes.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "meetups", "meetups", "text", "Plan a meetup, find people in your city.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "photos", "photos", "text", "Japan in pictures — your neighbourhood, your walk to work.", { slowModeSeconds: 0 }),
      ch("living-in-japan", "weekly-chat", "weekly-chat", "voice", "Sunday evening voice chat — open to everyone.", { inVoice: 2 }),
    ],
    interestRoles: [
      { id: "tokyo", label: "Tokyo", color: "#615dfa" },
      { id: "osaka", label: "Osaka", color: "#23d2e2" },
      { id: "newcomer", label: "New Arrival", color: "#ff7a51" },
      { id: "local", label: "Local Guide", color: "#f8468d" },
    ],
    rules: rules([
      ["Be specific", "\"Where do I live?\" gets better answers with a city and a budget."],
      ["No personal info", "Never post your exact address, phone number or visa details."],
      ["Meetups are public places", "First meetup with strangers: a café, daytime, bring a friend if you like."],
      ["English + Japanese both welcome", "Post in either — someone will always translate."],
    ]),
    pinned: [
      {
        id: "pin-jp-1",
        author: "marina",
        body: "Best konbini snack, go. Current champion: the salmon onigiri. Defend your pick in #food-and-drink.",
        created_at: "2026-12-04T12:02:00Z",
      },
    ],
    auditLog: [
      { id: "log-jp-1", action: "Pinned a message", actor: "marina", target: "Konbini snack thread", created_at: "2026-12-04T12:05:00Z" },
    ],
    reports: [],
    automodKeywords: ["visa service $", "guaranteed apartment"],
  },
  "street-artists": {
    visibility: "members-only",
    joinMode: "invite",
    channels: [
      ch("street-artists", "announcements", "announcements", "announcements", "Wall openings, group walks and legal walls.", { slowModeSeconds: 0 }),
      ch("street-artists", "general", "general", "text", "Murals, stickers and everything in between.", { slowModeSeconds: 0 }),
      ch("street-artists", "mural-spots", "mural-spots", "text", "Walls worth seeing — with permission info where it matters.", { slowModeSeconds: 0 }),
      ch("street-artists", "techniques", "techniques", "text", "Caps, cans, wheatpaste, stencils — how it's done.", { slowModeSeconds: 0 }),
      ch("street-artists", "critique-corner", "critique-corner", "forum", "One topic per piece — honest critique, kindly given.", { topicCount: 0 }),
      ch("street-artists", "paint-day", "paint-day", "voice", "Coordinate the weekend wall — who's bringing what.", { inVoice: 1 }),
    ],
    interestRoles: [
      { id: "muralist", label: "Muralist", color: "#615dfa" },
      { id: "sticker", label: "Sticker Artist", color: "#23d2e2" },
      { id: "photo", label: "Street Photographer", color: "#f8468d" },
    ],
    rules: rules([
      ["Members only, by invite", "This group stays small on purpose. Invite people you trust."],
      ["No illegal walls", "Don't post locations of illegal work, and don't encourage it."],
      ["Ask before photographing artists at work", "Some walls are legal, the artist still deserves a yes first."],
      ["Credit the artist", "Unknown artist? Say so — don't guess a name."],
    ]),
    pinned: [
      {
        id: "pin-art-1",
        author: "bearded",
        body: "New mural going up downtown this weekend — Saturday, 10am. The wall faces east so morning light is perfect. Bring cameras.",
        created_at: "2026-12-03T18:00:00Z",
      },
    ],
    auditLog: [
      { id: "log-art-1", action: "Changed join mode to invite-only", actor: "bearded", created_at: "2026-11-28T09:00:00Z", note: "Keeping the group small while the first walls go up." },
    ],
    reports: [],
    automodKeywords: ["free followers"],
  },
  "test-kitchen": {
    visibility: "public",
    joinMode: "open",
    channels: [
      ch("test-kitchen", "announcements", "announcements", "announcements", "Menu Fridays, tasting nights and admin news.", { slowModeSeconds: 0 }),
      ch("test-kitchen", "general", "general", "text", "We cook, we taste, we share recipes.", { slowModeSeconds: 0 }),
      ch("test-kitchen", "recipes", "recipes", "forum", "One topic per recipe — with the full method.", { topicCount: 0 }),
      ch("test-kitchen", "taste-tests", "taste-tests", "text", "Honest verdicts. \"Needs salt\" is a complete review.", { slowModeSeconds: 0 }),
      ch("test-kitchen", "shopping-list", "shopping-list", "text", "Where to find the weird ingredient, and what to swap in.", { slowModeSeconds: 0 }),
      ch("test-kitchen", "cook-along", "cook-along", "voice", "Cook the same dish at the same time, cameras on.", { inVoice: 2 }),
    ],
    interestRoles: [
      { id: "baker", label: "Baker", color: "#615dfa" },
      { id: "taster", label: "Taste Tester", color: "#23d2e2" },
      { id: "veg", label: "Plant-Based", color: "#ff7a51" },
    ],
    rules: rules([
      ["Recipes need quantities", "\"A bit of this\" is not a recipe. Grams, please."],
      ["Taste before you judge", "Try the dish before reviewing it — photos don't count as tasting."],
      ["Allergies are serious", "Label nuts, gluten and dairy in every recipe post."],
    ]),
    pinned: [
      {
        id: "pin-kitchen-1",
        author: "marina",
        body: "Testing the new recipe tonight. If it works, it's on the menu Friday — taste testers, be ready.",
        created_at: "2026-12-03T17:30:00Z",
      },
    ],
    auditLog: [
      { id: "log-kitchen-1", action: "Pinned a message", actor: "marina", target: "New recipe test", created_at: "2026-12-03T17:32:00Z" },
    ],
    reports: [],
    automodKeywords: ["miracle diet", "lose 10kg fast"],
  },
};

// ---------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------

/** Default rules for a group created from a template or with no seed. */
export const DEFAULT_GROUP_RULES: GroupRule[] = rules([
  ["Be kind", "Disagree with ideas, not people."],
  ["No spam", "One post per topic — put follow-ups in a thread."],
  ["Credit the maker", "Repost someone else's work only with their name attached."],
  ["Keep it on topic", "This group is about one thing. Side talk goes in #off-topic."],
]);

function buildMembers(
  group: GroupView,
  interestRoles: InterestRole[],
): GroupDetailMember[] {
  const members = DEMO_GROUP_MEMBERS[group.slug] ?? [];
  const ownerUsername = group.owner?.username ?? "";
  return members.map((m, i) => {
    const rawRole = m.role;
    const role: GroupRoleId =
      m.profile.username === ownerUsername
        ? "owner"
        : rawRole === "admin"
          ? "admin"
          : rawRole === "moderator"
            ? "moderator"
            : "member";
    const interest =
      interestRoles.length > 0
        ? [interestRoles[i % interestRoles.length].label]
        : [];
    const earned: string[] = [];
    if (role === "owner") earned.push("Founder");
    else if (i < 2) earned.push("Regular");
    if (i === 1) earned.push("Helpful Hand");
    return { profile: m.profile, role, interestRoles: interest, earnedRoles: earned };
  });
}

function buildDetail(group: GroupView, cfg: SeedConfig): GroupDetail {
  return {
    group,
    visibility: cfg.visibility,
    joinMode: cfg.joinMode,
    inviteCode: `dixlen.com/g/${group.slug}`,
    channels: cfg.channels,
    roles: GROUP_ROLES,
    interestRoles: cfg.interestRoles,
    earnedRoles: GROUP_EARNED_ROLES,
    rules: cfg.rules,
    membersByRole: buildMembers(group, cfg.interestRoles),
    pinned: cfg.pinned,
    auditLog: cfg.auditLog,
    reports: cfg.reports,
    automodKeywords: cfg.automodKeywords,
  };
}

/** Generic detail for a group with no seed record (e.g. one just
    created in the demo): announcements + a few starter channels and
    the default rules, so the group page still works end to end. */
export function fallbackDetail(group: GroupView): GroupDetail {
  const slug = group.slug;
  return {
    group,
    visibility: group.visibility === "public" ? "public" : "members-only",
    joinMode: "open",
    inviteCode: `dixlen.com/g/${slug}`,
    channels: [
      ch(slug, "announcements", "announcements", "announcements", "News from the admins.", {}),
      ch(slug, "general", "general", "text", "Say hello here first.", {}),
      ch(slug, "introductions", "introductions", "text", "New here? Tell us about yourself.", {}),
      ch(slug, "discussions", "discussions", "forum", "One topic per conversation.", { topicCount: 0 }),
      ch(slug, "off-topic", "off-topic", "text", "Everything else.", {}),
      ch(slug, "lounge", "lounge", "voice", "Drop in and say hi.", { inVoice: 0 }),
    ],
    roles: GROUP_ROLES,
    interestRoles: [],
    earnedRoles: GROUP_EARNED_ROLES,
    rules: DEFAULT_GROUP_RULES,
    membersByRole: buildMembers(group, []),
    pinned: [],
    auditLog: [
      {
        id: `log-${slug}-1`,
        action: "Group created",
        actor: group.owner?.username ?? "owner",
        created_at: group.created_at,
      },
    ],
    reports: [],
    automodKeywords: ["free coins", "buy followers"],
  };
}

/** Full detail for a demo group slug. Returns the seed record when
    one exists, a generated starter record for any other known group,
    and null for an unknown slug. */
export function getGroupDetail(
  slug: string,
  group?: GroupView,
): GroupDetail | null {
  const g = group ?? DEMO_GROUPS.find((x) => x.slug === slug);
  if (!g) return null;
  const cfg = SEED_CONFIG[slug];
  return cfg ? buildDetail(g, cfg) : fallbackDetail(g);
}

/** Posts filed under this group (from the demo feed). */
export function groupPosts(slug: string): PostView[] {
  const g = DEMO_GROUPS.find((x) => x.slug === slug);
  if (!g) return [];
  return DEMO_POSTS.filter((p) => p.group_id === g.id);
}

/** Forum topics filed under this group (Discord-style forum channels). */
export function groupTopics(slug: string) {
  return DEMO_TOPICS.filter((t) => t.board_slug === slug);
}

/** Display names of Marina's friends who are members — the
    "Groups your friends are in" signal for the directory. */
export function friendsInGroup(slug: string): string[] {
  const members = DEMO_GROUP_MEMBERS[slug] ?? [];
  return members
    .filter((m) => DEMO_FOLLOWING.includes(m.profile.username))
    .map((m) => m.profile.display_name ?? m.profile.username);
}

/** Directory categories, from the groups' tags. */
export const GROUP_CATEGORIES: string[] = Array.from(
  new Set(DEMO_GROUPS.map((g) => g.tag).filter((t): t is string => Boolean(t))),
).sort();

/** Demo profile lookup, re-exported for group pages. */
export function groupMemberProfile(username: string) {
  return demoProfile(username);
}

// ---------------------------------------------------------------------
// Creation templates — Discord's "start with 8–12 channels" rule.
// A new group is never a blank slate.
// ---------------------------------------------------------------------

export interface GroupTemplateChannel {
  name: string;
  kind: GroupChannelKind;
  description: string;
}

export interface GroupTemplate {
  id: "friends" | "interest" | "study";
  name: string;
  tagline: string;
  description: string;
  category: string;
  channels: GroupTemplateChannel[];
  /** Starter rules (the creator can edit them after). */
  rules: string[];
  joinMode: GroupJoinMode;
  visibility: GroupVisibility;
}

export const GROUP_TEMPLATES: GroupTemplate[] = [
  {
    id: "friends",
    name: "Friends hangout",
    tagline: "A home for your people",
    description:
      "For a friend group that wants one place to plan, share and hang out — instead of a group chat that scrolls away.",
    category: "Friends",
    channels: [
      { name: "announcements", kind: "announcements", description: "Plans and news from the admins." },
      { name: "general", kind: "text", description: "The everyday chat." },
      { name: "introductions", kind: "text", description: "New friends say hello here." },
      { name: "plans-and-meetups", kind: "text", description: "Where are we going, and when?" },
      { name: "photos", kind: "text", description: "Photos from the group — nights out, trips, silly stuff." },
      { name: "recommendations", kind: "text", description: "Films, places, food — what should we try?" },
      { name: "memories", kind: "forum", description: "One topic per memory — the trip, the party, the story." },
      { name: "game-night", kind: "voice", description: "Friday night games — drop in." },
      { name: "hangout", kind: "voice", description: "The always-open voice room." },
      { name: "off-topic", kind: "text", description: "Everything else." },
    ],
    rules: [
      "Be kind to each other — this is our place.",
      "What happens in the group stays in the group.",
      "No spam, no random invites without asking.",
    ],
    joinMode: "invite",
    visibility: "members-only",
  },
  {
    id: "interest",
    name: "Interest club",
    tagline: "A home for one obsession",
    description:
      "For people who share one interest — gaming, music, art, cooking — and want a place to show work, ask questions and meet up.",
    category: "Interest",
    channels: [
      { name: "announcements", kind: "announcements", description: "Club news, events and picks." },
      { name: "general", kind: "text", description: "The everyday chat." },
      { name: "introductions", kind: "text", description: "What do you make, play or collect?" },
      { name: "showcase", kind: "forum", description: "One topic per piece of work — show it, get feedback." },
      { name: "resources", kind: "text", description: "Guides, tools, links worth keeping." },
      { name: "events", kind: "text", description: "Meetups, streams, challenges." },
      { name: "questions", kind: "forum", description: "One topic per question — answered by the club." },
      { name: "feedback", kind: "text", description: "Honest, kind feedback on each other's work." },
      { name: "live-sessions", kind: "voice", description: "Scheduled live sessions — demos, listens, playthroughs." },
      { name: "casual-chat", kind: "voice", description: "Drop in and talk." },
      { name: "off-topic", kind: "text", description: "Everything else." },
    ],
    rules: [
      "Credit the maker when you share someone's work.",
      "Feedback is kind and specific.",
      "One showcase post per piece — put the rest in its thread.",
      "Keep it on topic; side talk goes in #off-topic.",
    ],
    joinMode: "open",
    visibility: "public",
  },
  {
    id: "study",
    name: "Study & support",
    tagline: "A home for getting better, together",
    description:
      "For a study group, a support circle or a practice group — shared resources, honest questions and accountability without pressure.",
    category: "Learning",
    channels: [
      { name: "announcements", kind: "announcements", description: "Schedules, deadlines and group news." },
      { name: "general", kind: "text", description: "The everyday chat." },
      { name: "introductions", kind: "text", description: "What are you learning, and where are you stuck?" },
      { name: "study-resources", kind: "text", description: "Notes, links, books, courses." },
      { name: "ask-questions", kind: "forum", description: "One topic per question — no question too small." },
      { name: "progress-logs", kind: "text", description: "What did you do today? Small wins count." },
      { name: "accountability", kind: "text", description: "Weekly check-ins — what you plan, what you did." },
      { name: "wins", kind: "text", description: "Finished something? Say it here." },
      { name: "quiet-study", kind: "voice", description: "Study together, quietly. Cameras optional." },
      { name: "group-study", kind: "voice", description: "Scheduled group study sessions." },
    ],
    rules: [
      "No question is too small to ask.",
      "Support, don't judge — everyone starts somewhere.",
      "Share sources, not just answers.",
      "What is shared in confidence stays in the group.",
    ],
    joinMode: "request",
    visibility: "members-only",
  },
];

export function groupTemplate(id: string): GroupTemplate {
  return (
    GROUP_TEMPLATES.find((t) => t.id === id) ?? GROUP_TEMPLATES[1]
  );
}

// Demo-mode data for the GitHub Pages static preview (NEXT_PUBLIC_DEMO=1).
//
// A complete, coherent mock world: the same names, numbers and posts on
// every page, so the demo reads like the real product. No network is
// involved — `mockRequest()` answers every api.* call, and the new
// demo-only pages (marketplace, badges, quests, ranks, credits, events,
// streams, blog, forum threads) read the tables below directly.
//
// Personas are the sample community from the original demo: Marina is
// the signed-in demo user; Neko Bebop, Sarah Diamond, Destroy Dex, Nick
// Grissom, Bearded Wonder, Tim Rogers and The Green Goo are the regulars.
// alice/bob stay as the test accounts from the real app. All timestamps
// are fixed ISO strings (2026-12-01) so prerendered HTML is stable;
// `timeAgo()` ages them naturally at view time.
//
// Nothing in this file runs in the normal build: api.ts only calls
// `mockRequest()` behind `IS_DEMO`, and the demo-only pages render a
// "not open yet" state when demo mode is off.
import { ApiError } from "./api";
import { assetUrl } from "./asset";
import type {
  AuthorView,
  CommentView,
  ConversationView,
  GroupMemberView,
  GroupView,
  MeView,
  MessageView,
  NotificationView,
  PostDetailResponse,
  PostView,
  ProfileView,
} from "./api";
import { IS_DEMO } from "./demo";

export { IS_DEMO };

// ---------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------

function profile(
  id: string,
  username: string,
  displayName: string,
  bio: string,
  points: number,
  followers: number,
  following: number,
  posts: number,
  location?: string,
  website?: string,
  coverUrl?: string | null,
  // Real template artwork: the zip's cartoon avatars (150x150). Visits
  // is the theme's profile stat (Marina 5.7K in the screenshots).
  avatarUrl?: string | null,
  visits?: number,
): ProfileView {
  return {
    id,
    username,
    display_name: displayName,
    bio,
    // Avatar/cover go through assetUrl() so the demo (basePath /Dixlen)
    // requests them under the subpath; in the normal build assetUrl()
    // is the identity function.
    avatar_url: avatarUrl ? assetUrl(avatarUrl) : null,
    cover_url: coverUrl ? assetUrl(coverUrl) : null,
    location: location ?? null,
    website: website ?? null,
    points,
    followers_count: followers,
    following_count: following,
    posts_count: posts,
    visits: visits ?? 0,
    created_at: "2025-06-14T10:00:00Z",
  };
}

export const DEMO_MARINA = profile(
  "u-marina",
  "marina",
  "Marina",
  "Streamer and cosplayer. I make costumes, play games badly, and post too many photos.",
  162,
  342,
  128,
  24,
  "Tokyo, Japan",
  "marina.gg",
  "/landing-community.jpg",
  "/vk/avatars/13.jpg",
  5700,
);

export const DEMO_ME: MeView = { ...DEMO_MARINA, email: "marina@dixlen.demo" };

export const DEMO_USERS: ProfileView[] = [
  DEMO_MARINA,
  profile(
    "u-neko",
    "neko",
    "Neko Bebop",
    "Streamer. I play Court Striker GO and other games. Business: neko@bebop.gg",
    1480,
    12400,
    312,
    86,
    "Osaka, Japan",
    "neko.gg",
    null,
    "/vk/avatars/03.jpg",
    18900,
  ),
  profile(
    "u-sarah",
    "sarah",
    "Sarah Diamond",
    "Video creator — walkthroughs, retro games and unboxings.",
    860,
    8200,
    204,
    64,
    "London, UK",
    "sarahdiamond.tv",
    null,
    "/vk/avatars/10.jpg",
    12400,
  ),
  profile(
    "u-dex",
    "dex",
    "Destroy Dex",
    "Hello! I'm James Hart, but I go by the name of Destroy Dex. Retro gamer, speedrunner, collector of old cartridges.",
    640,
    5900,
    98,
    112,
    "Austin, TX",
    undefined,
    null,
    "/vk/avatars/08.jpg",
    9200,
  ),
  profile(
    "u-nick",
    "nick",
    "Nick Grissom",
    "Quest completer. I post when I finally pass the quest.",
    320,
    2100,
    76,
    45,
    undefined,
    undefined,
    null,
    "/vk/avatars/06.jpg",
    3400,
  ),
  profile(
    "u-bearded",
    "bearded",
    "Bearded Wonder",
    "Beard enthusiast. Maker of things. The workshop is finally clean.",
    540,
    3300,
    145,
    58,
    "Portland, OR",
    undefined,
    null,
    "/vk/avatars/01.jpg",
    5100,
  ),
  profile(
    "u-tim",
    "tim",
    "Tim Rogers",
    "Cosplayer and photographer. Weekend shoots and convention stories.",
    95,
    480,
    210,
    19,
    "Seoul, South Korea",
    undefined,
    null,
    "/vk/avatars/04.jpg",
    1200,
  ),
  profile(
    "u-goo",
    "goo",
    "The Green Goo",
    "Professional lurker, amateur reactor. Here for the love.",
    210,
    1100,
    60,
    33,
    undefined,
    undefined,
    null,
    "/vk/avatars/11.jpg",
    2600,
  ),
  profile("u-alice", "alice", "Alice", "Just exploring Dixlen.", 45, 12, 8, 3, undefined, undefined, null, "/vk/avatars/02.jpg", 180),
  profile("u-bob", "bob", "Bob", "Bob.", 30, 9, 11, 2, undefined, undefined, null, "/vk/avatars/12.jpg", 120),
];

const VERIFIED = new Set(["marina", "neko", "sarah", "dex"]);

export function demoAuthor(username: string): AuthorView {
  const u = DEMO_USERS.find((x) => x.username === username);
  if (!u) throw new ApiError(`No member called @${username}`, 404);
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    avatar_url: u.avatar_url,
    points: u.points,
    verified: VERIFIED.has(username),
    pro: username === "marina",
  };
}

export function demoProfile(username: string): ProfileView {
  const u = DEMO_USERS.find((x) => x.username === username);
  if (!u) throw new ApiError(`No member called @${username}`, 404);
  return u;
}

// ---------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------

function post(
  id: string,
  authorUsername: string,
  body: string,
  createdAt: string,
  opts: Partial<PostView> = {},
): PostView {
  return {
    id,
    author: demoAuthor(authorUsername),
    group_id: opts.group_id ?? null,
    body,
    image_url: opts.image_url ?? null,
    visibility: "public",
    reaction_counts: opts.reaction_counts ?? { like: 0 },
    my_reaction: null,
    comments_count: opts.comments_count ?? 0,
    activity_kind: opts.activity_kind,
    activity_target: opts.activity_target ?? null,
    activity_target_href: opts.activity_target_href ?? null,
    shares_count: opts.shares_count ?? 0,
    created_at: createdAt,
    media: opts.media ?? null,
    poll: opts.poll ?? null,
  };
}

export const DEMO_POSTS: PostView[] = [
  post(
    "p1",
    "neko",
    "Hi to everyone! Check out my latest video of the outlaws expansion for Court Striker GO. I'm really excited because my last video had almost 50,000 views.",
    "2026-12-01T16:24:00Z",
    {
      reaction_counts: { like: 14, love: 9, haha: 2, wow: 3 },
      comments_count: 2,
      shares_count: 3,
      media: {
        kind: "video",
        title: "Dragon Ball Z: Kakarot — Opening Movie Trailer | PS4",
        url: "https://www.youtube.com/watch?v=rk-wIgg9fNk",
      },
    },
  ),
  post(
    "p2",
    "sarah",
    "I've created a poll to ask all of you what you would like to see more in my upcoming videos! It will only take a couple of seconds...thanks to all in advance!!",
    "2026-12-01T16:15:00Z",
    {
      reaction_counts: { like: 11, love: 6, haha: 4 },
      comments_count: 1,
      shares_count: 1,
      poll: {
        question: "What do you wanna see in my upcoming videos?",
        options: [
          { label: "Retro Games", votes: 14 },
          { label: "Walkthroughs", votes: 23 },
          { label: "Unboxings", votes: 9 },
        ],
        ends_at: "2026-12-06T16:15:00Z",
      },
    },
  ),
  post(
    "p3",
    "nick",
    "When you finally pass the quest…",
    "2026-12-01T15:40:00Z",
    {
      reaction_counts: { like: 8, haha: 12, love: 3 },
      comments_count: 1,
      shares_count: 2,
      media: { kind: "gif", title: "Quest passed!", url: assetUrl("/vk/forum/01.png") },
    },
  ),
  post(
    "p4",
    "dex",
    "Just finished a 6-hour speedrun of the original. New personal best — 1:42:37. The last boss still hates me.",
    "2026-12-01T14:05:00Z",
    {
      reaction_counts: { like: 22, love: 5, wow: 4 },
      comments_count: 3,
      shares_count: 4,
    },
  ),
  post(
    "p5",
    "marina",
    "New cosplay is finally done — took three weekends of sewing. What do you think?",
    "2026-12-01T12:30:00Z",
    {
      group_id: "g-cosplayers",
      image_url: assetUrl("/landing-community.jpg"),
      reaction_counts: { like: 19, love: 12, wow: 6 },
      comments_count: 2,
      shares_count: 8,
    },
  ),
  post(
    "p6",
    "bearded",
    "The workshop is finally clean. New build video on Friday — a desk made from one sheet of plywood.",
    "2026-12-01T10:12:00Z",
    { reaction_counts: { like: 11 }, comments_count: 0 },
  ),
  post(
    "p7",
    "tim",
    "Photos from the weekend shoot are up — the cosplay group was incredible. Full set in my profile.",
    "2026-12-01T08:45:00Z",
    {
      reaction_counts: { like: 17, love: 8, wow: 2 },
      comments_count: 4,
      shares_count: 2,
    },
  ),
  post(
    "p8",
    "sarah",
    "Unboxing the new retro console tonight at 8pm. Bring snacks.",
    "2026-11-30T20:20:00Z",
    { reaction_counts: { like: 9 }, comments_count: 1, shares_count: 1 },
  ),
  post(
    "p9",
    "tim",
    "New track is up — recorded it in my bedroom, be gentle. Link in the comments.",
    "2026-11-30T18:02:00Z",
    {
      group_id: "g-indie-music",
      reaction_counts: { like: 13, love: 7 },
      comments_count: 2,
      shares_count: 1,
    },
  ),
  post(
    "p12",
    "dex",
    "That explains it. I'll practice it anyway — even if it's not marathon-legal, it's fun.",
    "2026-11-30T17:44:00Z",
    {
      activity_kind: "forum_reply",
      activity_target: "Any% route discussion — new skip found?",
      activity_target_href: "/forums/t3",
      reaction_counts: { like: 11 },
      comments_count: 2,
      shares_count: 0,
    },
  ),
  post(
    "p10",
    "dex",
    "Anyone else still have their original cartridges? Found my whole collection in a box at my parents' place.",
    "2026-11-30T15:33:00Z",
    {
      group_id: "g-retro-gamers",
      reaction_counts: { like: 26, love: 4, wow: 8 },
      comments_count: 5,
      shares_count: 5,
    },
  ),
  post(
    "p13",
    "sarah",
    "December playlist thread! One rule: at least one track has to be from a band with fewer than 1,000 listeners. Go.",
    "2026-11-30T09:00:00Z",
    {
      group_id: "g-indie-music",
      activity_kind: "forum_topic",
      activity_target: "Share your December playlist",
      activity_target_href: "/forums/t4",
      reaction_counts: { like: 12, love: 3 },
      comments_count: 2,
      shares_count: 2,
    },
  ),
  post(
    "p14",
    "nick",
    "",
    "2026-11-29T15:12:00Z",
    {
      activity_kind: "new_group",
      activity_target: "Test Kitchen",
      activity_target_href: "/groups/test-kitchen",
      reaction_counts: { like: 5 },
      comments_count: 0,
      shares_count: 0,
    },
  ),
  post(
    "p11",
    "marina",
    "Foam for the big flat pieces, Worbla only for the details. My last set was 90% foam and nobody could tell.",
    "2026-11-29T10:12:00Z",
    {
      activity_kind: "forum_reply",
      activity_target: "Best fabric for armor builds?",
      activity_target_href: "/forums/t1",
      reaction_counts: { like: 6 },
      comments_count: 1,
      shares_count: 0,
    },
  ),
  post(
    "p15",
    "tim",
    "This speedrun deserves way more views. Sharing it for everyone who missed it.",
    "2026-11-28T20:30:00Z",
    {
      activity_kind: "share",
      activity_target: "Neko Bebop's video",
      activity_target_href: "/u/neko",
      reaction_counts: { like: 7 },
      comments_count: 0,
      shares_count: 6,
    },
  ),
  post(
    "p16",
    "marina",
    "",
    "2026-11-28T12:00:00Z",
    {
      activity_kind: "friendship",
      activity_target: "Sarah Diamond",
      activity_target_href: "/u/sarah",
      reaction_counts: { like: 9, love: 2 },
      comments_count: 0,
      shares_count: 0,
    },
  ),
  post(
    "p17",
    "dex",
    "",
    "2026-11-27T18:45:00Z",
    {
      activity_kind: "joined_group",
      activity_target: "Retro Gamers",
      activity_target_href: "/groups/retro-gamers",
      reaction_counts: { like: 4 },
      comments_count: 0,
      shares_count: 0,
    },
  ),
  post(
    "p18",
    "alice",
    "Just joined Dixlen — still finding my way around. What should I check out first?",
    "2026-11-26T14:20:00Z",
    {
      reaction_counts: { like: 2 },
      comments_count: 0,
      shares_count: 0,
    },
  ),
  post(
    "p19",
    "bob",
    "Clear skies over the city tonight — took this from the rooftop.",
    "2026-11-25T16:00:00Z",
    {
      activity_kind: "photo",
      image_url: assetUrl("/vk/login-background.jpg"),
      reaction_counts: { like: 3 },
      comments_count: 0,
      shares_count: 1,
    },
  ),
  post(
    "p20",
    "goo",
    "Professional lurker update: still lurking. The feed is too good to leave.",
    "2026-11-25T10:15:00Z",
    {
      reaction_counts: { like: 3, haha: 5 },
      comments_count: 0,
      shares_count: 0,
    },
  ),
];

export const DEMO_COMMENTS: Record<string, CommentView[]> = {
  p1: [
    {
      id: "c-p1-1",
      post_id: "p1",
      parent_id: null,
      author: demoAuthor("dex"),
      body: "That outlaws expansion looks wild, can't wait to try it.",
      created_at: "2026-12-01T16:31:00Z",
    },
    {
      id: "c-p1-2",
      post_id: "p1",
      parent_id: null,
      author: demoAuthor("sarah"),
      body: "50k views! Congrats, Neko!",
      created_at: "2026-12-01T16:35:00Z",
    },
  ],
  p2: [
    {
      id: "c-p2-1",
      post_id: "p2",
      parent_id: null,
      author: demoAuthor("neko"),
      body: "Walkthroughs, obviously. The retro stuff can wait.",
      created_at: "2026-12-01T16:20:00Z",
    },
  ],
  p3: [
    {
      id: "c-p3-1",
      post_id: "p3",
      parent_id: null,
      author: demoAuthor("marina"),
      body: "Took you long enough!",
      created_at: "2026-12-01T15:52:00Z",
    },
  ],
  p4: [
    {
      id: "c-p4-1",
      post_id: "p4",
      parent_id: null,
      author: demoAuthor("nick"),
      body: "1:42:37 is unreal. Teach me your ways.",
      created_at: "2026-12-01T14:20:00Z",
    },
    {
      id: "c-p4-2",
      post_id: "p4",
      parent_id: null,
      author: demoAuthor("tim"),
      body: "The last boss hates everyone, don't take it personally.",
      created_at: "2026-12-01T14:44:00Z",
    },
    {
      id: "c-p4-3",
      post_id: "p4",
      parent_id: "c-p4-1",
      author: demoAuthor("dex"),
      body: "Practice run #214. It finally clicked.",
      created_at: "2026-12-01T14:51:00Z",
    },
  ],
  p5: [
    {
      id: "c-p5-1",
      post_id: "p5",
      parent_id: null,
      author: demoAuthor("neko"),
      body: "Three weekends?! Worth it — this looks amazing.",
      created_at: "2026-12-01T12:48:00Z",
    },
    {
      id: "c-p5-2",
      post_id: "p5",
      parent_id: null,
      author: demoAuthor("sarah"),
      body: "The details on the shoulders are perfect.",
      created_at: "2026-12-01T13:05:00Z",
    },
  ],
  p7: [
    {
      id: "c-p7-1",
      post_id: "p7",
      parent_id: null,
      author: demoAuthor("marina"),
      body: "That group shot belongs in a gallery.",
      created_at: "2026-12-01T09:02:00Z",
    },
    {
      id: "c-p7-2",
      post_id: "p7",
      parent_id: null,
      author: demoAuthor("goo"),
      body: "Incredible light in these.",
      created_at: "2026-12-01T09:15:00Z",
    },
    {
      id: "c-p7-3",
      post_id: "p7",
      parent_id: null,
      author: demoAuthor("bearded"),
      body: "Where was this shot? The location is perfect.",
      created_at: "2026-12-01T09:40:00Z",
    },
    {
      id: "c-p7-4",
      post_id: "p7",
      parent_id: "c-p7-3",
      author: demoAuthor("tim"),
      body: "Old warehouse outside the city. Happy to share the spot.",
      created_at: "2026-12-01T09:58:00Z",
    },
  ],
  p8: [
    {
      id: "c-p8-1",
      post_id: "p8",
      parent_id: null,
      author: demoAuthor("dex"),
      body: "Save me a seat. Bringing the good snacks.",
      created_at: "2026-11-30T20:41:00Z",
    },
  ],
  p9: [
    {
      id: "c-p9-1",
      post_id: "p9",
      parent_id: null,
      author: demoAuthor("sarah"),
      body: "The bridge on this one is beautiful.",
      created_at: "2026-11-30T18:30:00Z",
    },
    {
      id: "c-p9-2",
      post_id: "p9",
      parent_id: null,
      author: demoAuthor("marina"),
      body: "Bedroom recordings hit different. Love it.",
      created_at: "2026-11-30T19:02:00Z",
    },
  ],
  p10: [
    {
      id: "c-p10-1",
      post_id: "p10",
      parent_id: null,
      author: demoAuthor("nick"),
      body: "Still have mine, in a shoebox, exactly where I left them in 2009.",
      created_at: "2026-11-30T15:50:00Z",
    },
    {
      id: "c-p10-2",
      post_id: "p10",
      parent_id: null,
      author: demoAuthor("bearded"),
      body: "My parents threw mine out. I still haven't forgiven them.",
      created_at: "2026-11-30T16:12:00Z",
    },
    {
      id: "c-p10-3",
      post_id: "p10",
      parent_id: null,
      author: demoAuthor("tim"),
      body: "The labels alone are worth framing.",
      created_at: "2026-11-30T16:40:00Z",
    },
    {
      id: "c-p10-4",
      post_id: "p10",
      parent_id: null,
      author: demoAuthor("goo"),
      body: "Pics or it didn't happen.",
      created_at: "2026-11-30T17:05:00Z",
    },
    {
      id: "c-p10-5",
      post_id: "p10",
      parent_id: "c-p10-1",
      author: demoAuthor("dex"),
      body: "Post a photo of the shoebox. I need to see this.",
      created_at: "2026-11-30T17:20:00Z",
    },
  ],
};

export function demoPost(id: string): PostView {
  const p = DEMO_POSTS.find((x) => x.id === id);
  if (!p) throw new ApiError(`No post with that id`, 404);
  return p;
}

export function demoPostDetail(id: string): PostDetailResponse {
  return { post: demoPost(id), comments: DEMO_COMMENTS[id] ?? [] };
}

// ---------------------------------------------------------------------
// Stories (demo only, Instagram-style row on the home feed)
// ---------------------------------------------------------------------

export interface DemoStory {
  id: string;
  username: string;
  /** Full-screen viewer image — a post photo or the member's avatar. */
  image: string;
  created_at: string;
}

export const DEMO_STORIES: DemoStory[] = [
  { id: "st-marina", username: "marina", image: assetUrl("/landing-community.jpg"), created_at: "2026-12-05T08:40:00Z" },
  { id: "st-neko", username: "neko", image: assetUrl("/vk/avatars/03.jpg"), created_at: "2026-12-05T08:12:00Z" },
  { id: "st-sarah", username: "sarah", image: assetUrl("/vk/avatars/10.jpg"), created_at: "2026-12-05T07:48:00Z" },
  { id: "st-dex", username: "dex", image: assetUrl("/vk/avatars/08.jpg"), created_at: "2026-12-05T07:20:00Z" },
  { id: "st-nick", username: "nick", image: assetUrl("/vk/avatars/06.jpg"), created_at: "2026-12-05T06:55:00Z" },
  { id: "st-tim", username: "tim", image: assetUrl("/vk/avatars/04.jpg"), created_at: "2026-12-05T06:30:00Z" },
  { id: "st-bearded", username: "bearded", image: assetUrl("/vk/avatars/01.jpg"), created_at: "2026-12-05T06:05:00Z" },
  { id: "st-goo", username: "goo", image: assetUrl("/vk/avatars/11.jpg"), created_at: "2026-12-05T05:40:00Z" },
  { id: "st-bob", username: "bob", image: assetUrl("/vk/login-background.jpg"), created_at: "2026-12-05T05:15:00Z" },
];

// ---------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------

function group(
  id: string,
  slug: string,
  name: string,
  description: string,
  tag: string,
  visibility: "public" | "private",
  ownerUsername: string,
  membersCount: number,
  postsCount: number,
  isMember: boolean,
  visits?: number,
): GroupView {
  return {
    id,
    slug,
    name,
    description,
    tag,
    cover_url: null,
    visibility,
    owner: demoAuthor(ownerUsername),
    members_count: membersCount,
    posts_count: postsCount,
    visits: visits ?? 0,
    is_member: isMember,
    created_at: "2025-08-02T10:00:00Z",
  };
}

export const DEMO_GROUPS: GroupView[] = [
  group(
    "g-cosplayers",
    "cosplayers-of-the-world",
    "Cosplayers of the World",
    "A group for cosplayers from everywhere. Share your costumes, shoots and convention stories.",
    "Cosplay",
    "public",
    "neko",
    5,
    1,
    true,
    7300,
  ),
  group(
    "g-retro-gamers",
    "retro-gamers",
    "Retro Gamers",
    "Old consoles, old cartridges, new high scores.",
    "Gaming",
    "public",
    "dex",
    4,
    1,
    false,
    11200,
  ),
  group(
    "g-indie-music",
    "indie-music-club",
    "Indie Music Club",
    "For people who make and love indie music.",
    "Music",
    "public",
    "sarah",
    3,
    2,
    false,
    4100,
  ),
  group(
    "g-living-japan",
    "living-in-japan",
    "Living in Japan",
    "Life in Japan — tips, photos and meetups.",
    "Travel",
    "public",
    "marina",
    3,
    0,
    true,
    5200,
  ),
  group(
    "g-street-artists",
    "street-artists",
    "Street Artists",
    "Murals, stickers and everything in between.",
    "Art",
    "private",
    "bearded",
    3,
    0,
    false,
    2900,
  ),
  group(
    "g-test-kitchen",
    "test-kitchen",
    "Test Kitchen",
    "We cook, we taste, we share recipes.",
    "Cooking",
    "public",
    "marina",
    3,
    0,
    true,
    3100,
  ),
];

export function demoGroup(slug: string): GroupView {
  const g = DEMO_GROUPS.find((x) => x.slug === slug);
  if (!g) throw new ApiError(`No group with that address`, 404);
  return g;
}

function membersFor(usernames: string[], roles: Record<string, string>): GroupMemberView[] {
  return usernames.map((u) => ({
    profile: demoProfile(u),
    role: roles[u] ?? "member",
  }));
}

export const DEMO_GROUP_MEMBERS: Record<string, GroupMemberView[]> = {
  "cosplayers-of-the-world": membersFor(
    ["neko", "marina", "tim", "sarah", "goo"],
    { neko: "admin", marina: "moderator" },
  ),
  "retro-gamers": membersFor(["dex", "nick", "tim", "bearded"], { dex: "admin" }),
  "indie-music-club": membersFor(["sarah", "tim", "marina"], { sarah: "admin" }),
  "living-in-japan": membersFor(["marina", "tim", "neko"], { marina: "admin" }),
  "street-artists": membersFor(["bearded", "goo", "sarah"], { bearded: "admin" }),
  "test-kitchen": membersFor(["marina", "nick", "bearded"], { marina: "admin" }),
};

// ---------------------------------------------------------------------
// Follows (Marina's social graph)
// ---------------------------------------------------------------------

export const DEMO_FOLLOWING = ["neko", "sarah", "dex", "nick", "bearded", "tim"];
export const DEMO_FOLLOWERS = ["neko", "sarah", "dex", "goo", "tim", "alice", "bob"];

// ---------------------------------------------------------------------
// Conversations / messages
// ---------------------------------------------------------------------

function conversation(
  id: string,
  otherUsername: string,
  lastBody: string,
  lastAt: string,
  unread: number,
): ConversationView {
  return {
    id,
    other_user: demoAuthor(otherUsername),
    last_body: lastBody,
    last_at: lastAt,
    unread_count: unread,
    updated_at: lastAt,
    created_at: "2025-09-01T10:00:00Z",
  };
}

export const DEMO_CONVERSATIONS: ConversationView[] = [
  conversation(
    "conv-neko",
    "neko",
    "Can you stream the new game?",
    "2026-12-01T16:40:00Z",
    2,
  ),
  conversation(
    "conv-sarah",
    "sarah",
    "Awesome! I'll see you there!",
    "2026-12-01T13:22:00Z",
    0,
  ),
  conversation(
    "conv-dex",
    "dex",
    "Great! Then we'll meet with them at the party...",
    "2026-11-30T21:05:00Z",
    1,
  ),
];

function msg(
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

// AI chat partners have no profile in DEMO_USERS — they are not members,
// they are assistants. Their avatars are the real brand logos
// (/ai/chatgpt.svg, /ai/claude.svg), shown as circles in the chat list,
// thread headers and message avatars.
export function aiAuthor(kind: "chatgpt" | "claude"): AuthorView {
  return kind === "chatgpt"
    ? {
        id: "ai-chatgpt",
        username: "chatgpt",
        display_name: "ChatGPT",
        avatar_url: assetUrl("/ai/chatgpt.svg"),
      }
    : {
        id: "ai-claude",
        username: "claude",
        display_name: "Claude",
        avatar_url: assetUrl("/ai/claude.svg"),
      };
}

function threadMsg(
  id: string,
  convId: string,
  sender: AuthorView,
  body: string,
  createdAt: string,
  views?: number,
): MessageView {
  return {
    id,
    conversation_id: convId,
    sender_id: sender.id,
    sender,
    body,
    created_at: createdAt,
    views,
  };
}

export const DEMO_MESSAGES: Record<string, MessageView[]> = {
  "conv-neko": [
    msg("m-n1", "conv-neko", "neko", "Hi Marina! It's been a long time!", "2026-12-01T16:02:00Z"),
    msg("m-n2", "conv-neko", "marina", "You're right, it's been a really long time! I think the last time we saw was at Neko's party", "2026-12-01T16:05:00Z"),
    msg("m-n3", "conv-neko", "neko", "Yeah! I remember now! The stream launch party", "2026-12-01T16:08:00Z"),
    msg("m-n4", "conv-neko", "neko", "That reminds me that I wanted to ask you something", "2026-12-01T16:20:00Z"),
    msg("m-n5", "conv-neko", "neko", "Can you stream the new game?", "2026-12-01T16:40:00Z"),
    msg("m-n6", "conv-neko", "marina", "I'm sending you the latest news of the release...", "2026-12-01T16:41:00Z"),
  ],
  "conv-sarah": [
    msg("m-s1", "conv-sarah", "sarah", "Did you see the poll results? Walkthroughs are winning!", "2026-12-01T13:10:00Z"),
    msg("m-s2", "conv-sarah", "marina", "Of course they are. Everyone wants the walkthroughs.", "2026-12-01T13:15:00Z"),
    msg("m-s3", "conv-sarah", "sarah", "Great! Then we'll meet with them at the party...", "2026-12-01T13:20:00Z"),
    msg("m-s4", "conv-sarah", "marina", "Awesome! I'll see you there!", "2026-12-01T13:22:00Z"),
  ],
  "conv-dex": [
    msg("m-d1", "conv-dex", "dex", "New personal best today. 1:42:37!", "2026-11-30T20:48:00Z"),
    msg("m-d2", "conv-dex", "marina", "That's unreal. When's the next attempt?", "2026-11-30T20:55:00Z"),
    msg("m-d3", "conv-dex", "dex", "Great! Then we'll meet with them at the party...", "2026-11-30T21:05:00Z"),
  ],

  // -- Group chats (Telegram-style: groups live inside Messages now) --
  "group-cosplayers-of-the-world": [
    msg("m-gc1", "group-cosplayers-of-the-world", "neko", "Sewing night is on for Friday — bring whatever you're working on.", "2026-12-05T07:10:00Z"),
    msg("m-gc2", "group-cosplayers-of-the-world", "marina", "I'll bring the armor set. The shoulder pieces finally stopped falling off.", "2026-12-05T07:24:00Z"),
    msg("m-gc3", "group-cosplayers-of-the-world", "tim", "Can someone bring a heat gun? Mine died mid-seam.", "2026-12-05T07:31:00Z"),
  ],
  "group-retro-gamers": [
    msg("m-gr1", "group-retro-gamers", "dex", "New skip saves 40 seconds in world 3. Frame-perfect on hardware, easy on emulator.", "2026-12-05T06:50:00Z"),
    msg("m-gr2", "group-retro-gamers", "nick", "So is it legal for the marathon or not?", "2026-12-05T07:02:00Z"),
    msg("m-gr3", "group-retro-gamers", "dex", "Hardware only, so no. Still fun to practice though.", "2026-12-05T07:15:00Z"),
  ],
  "group-indie-music-club": [
    msg("m-gi1", "group-indie-music-club", "sarah", "December playlist thread is open — one track from a band under 1,000 listeners.", "2026-12-04T20:10:00Z"),
    msg("m-gi2", "group-indie-music-club", "tim", "My pick is a bedroom recording from Busan. 300 listeners.", "2026-12-04T20:26:00Z"),
    msg("m-gi3", "group-indie-music-club", "marina", "Adding everything here to my queue for the listening party.", "2026-12-04T20:41:00Z"),
  ],
  "group-living-in-japan": [
    msg("m-gj1", "group-living-in-japan", "marina", "Best konbini snack, go.", "2026-12-04T12:02:00Z"),
    msg("m-gj2", "group-living-in-japan", "neko", "Onigiri. Salmon. No debate.", "2026-12-04T12:05:00Z"),
    msg("m-gj3", "group-living-in-japan", "tim", "The egg sandwiches. I will not be taking questions.", "2026-12-04T12:11:00Z"),
  ],
  "group-street-artists": [
    msg("m-gs1", "group-street-artists", "bearded", "New mural going up downtown this weekend — bring cameras.", "2026-12-03T18:00:00Z"),
    msg("m-gs2", "group-street-artists", "goo", "What time? I'll bring the good lens.", "2026-12-03T18:14:00Z"),
    msg("m-gs3", "group-street-artists", "sarah", "Saturday, 10am. The wall faces east so morning light is perfect.", "2026-12-03T18:22:00Z"),
  ],
  "group-test-kitchen": [
    msg("m-gt1", "group-test-kitchen", "marina", "Testing the new recipe tonight. If it works, it's on the menu Friday.", "2026-12-03T17:30:00Z"),
    msg("m-gt2", "group-test-kitchen", "nick", "I'll be the taste tester. It's a tough job but someone has to do it.", "2026-12-03T17:44:00Z"),
    msg("m-gt3", "group-test-kitchen", "bearded", "Save me a plate. I'll bring bread.", "2026-12-03T17:52:00Z"),
  ],

  // -- Channels (one-way: announcements only, with view counts) -------
  "channel-dixlen": [
    threadMsg(
      "m-ch1",
      "channel-dixlen",
      { id: "dixlen", username: "dixlen", display_name: "Dixlen", avatar_url: assetUrl("/vk/logo.png") },
      "Welcome to Dixlen! This channel is where we post community news, new features and event announcements.",
      "2026-12-01T09:00:00Z",
      12400,
    ),
    threadMsg(
      "m-ch2",
      "channel-dixlen",
      { id: "dixlen", username: "dixlen", display_name: "Dixlen", avatar_url: assetUrl("/vk/logo.png") },
      "New: groups now live inside chat. Your groups are right here in Messages — no more switching tabs.",
      "2026-12-05T08:00:00Z",
      9800,
    ),
    threadMsg(
      "m-ch3",
      "channel-dixlen",
      { id: "dixlen", username: "dixlen", display_name: "Dixlen", avatar_url: assetUrl("/vk/logo.png") },
      "This weekend: the Retro Speedrun Marathon starts Saturday at 12:00 PM. Sign up in the Retro Gamers group chat.",
      "2026-12-05T09:30:00Z",
      7300,
    ),
  ],

  // -- AI chats: talk to ChatGPT and Claude inside Dixlen -------------
  "ai-chatgpt": [
    threadMsg("m-ai1", "ai-chatgpt", demoAuthor("marina"), "Help me write a caption for my new cosplay post — something short, no cringe.", "2026-12-05T08:02:00Z"),
    threadMsg("m-ai2", "ai-chatgpt", aiAuthor("chatgpt"), "How about: “Three weekends of sewing, one very patient cat, and it's finally done.” Want a version with hashtags?", "2026-12-05T08:02:00Z"),
    threadMsg("m-ai3", "ai-chatgpt", demoAuthor("marina"), "Yes, add hashtags — cosplay and gaming ones.", "2026-12-05T08:05:00Z"),
    threadMsg("m-ai4", "ai-chatgpt", aiAuthor("chatgpt"), "Here you go: “Three weekends of sewing, one very patient cat, and it's finally done. #cosplay #cosplayer #handmade #gaming” — I kept it to four so it doesn't look like spam.", "2026-12-05T08:05:00Z"),
    threadMsg("m-ai5", "ai-chatgpt", demoAuthor("marina"), "Perfect. Can you also suggest a good time to post it?", "2026-12-05T08:09:00Z"),
    threadMsg("m-ai6", "ai-chatgpt", aiAuthor("chatgpt"), "Your followers are most active 6–9pm your time. Post at 7pm and pin a comment with the build progress photos.", "2026-12-05T08:09:00Z"),
    threadMsg("m-ai7", "ai-chatgpt", demoAuthor("marina"), "Done. You're officially my caption writer now.", "2026-12-05T08:12:00Z"),
    threadMsg("m-ai8", "ai-chatgpt", aiAuthor("chatgpt"), "Deal. Bring me the next costume and I'll bring the words.", "2026-12-05T08:12:00Z"),
  ],
  "ai-claude": [
    threadMsg("m-ac1", "ai-claude", demoAuthor("marina"), "Give me 3 ideas for a retro game stream this weekend.", "2026-12-05T07:40:00Z"),
    threadMsg("m-ac2", "ai-claude", aiAuthor("claude"), "1. A “chat picks the game” poll stream. 2. Speedrun attempts with a 10-minute timer per try. 3. A blind playthrough of a game you've never touched. Which one sounds fun?", "2026-12-05T07:40:00Z"),
    threadMsg("m-ac3", "ai-claude", demoAuthor("marina"), "The blind playthrough — but which game?", "2026-12-05T07:44:00Z"),
    threadMsg("m-ac4", "ai-claude", aiAuthor("claude"), "Pick something short and weird — a 90s platformer with a cult following. Your reactions carry the stream, not the game. Want me to find three options under 2 hours?", "2026-12-05T07:44:00Z"),
    threadMsg("m-ac5", "ai-claude", demoAuthor("marina"), "Yes please, under 2 hours, and nothing too scary.", "2026-12-05T07:48:00Z"),
    threadMsg("m-ac6", "ai-claude", aiAuthor("claude"), "Here are three: a puzzle platformer (1h 20m), a cozy adventure (1h 45m), and a racing game with a great soundtrack (1h 30m). All cheap, all stream-friendly.", "2026-12-05T07:48:00Z"),
    threadMsg("m-ac7", "ai-claude", demoAuthor("marina"), "I'll take the cozy adventure. Title ideas?", "2026-12-05T07:52:00Z"),
    threadMsg("m-ac8", "ai-claude", aiAuthor("claude"), "“I've never played this — let's fix that.” Short, honest, and it tells viewers exactly what they're getting.", "2026-12-05T07:52:00Z"),
  ],
};

// ---------------------------------------------------------------------
// Chat registry: every non-DM thread in Messages (groups, channels, AI)
// ---------------------------------------------------------------------

export interface DemoChatMeta {
  id: string;
  kind: "group" | "channel" | "ai";
  title: string;
  subtitle: string;
  unread: number;
  /** Letter shown in the circle tile (groups/channels); AI uses its logo. */
  initial: string;
  /** Muted thread — shows the mute icon in the chat list. */
  muted?: boolean;
}

export const DEMO_CHAT_THREADS: DemoChatMeta[] = [
  ...DEMO_GROUPS.map((g) => ({
    id: `group-${g.slug}`,
    kind: "group" as const,
    title: g.name,
    subtitle: `${g.members_count} members`,
    unread: g.slug === "cosplayers-of-the-world" ? 3 : g.slug === "retro-gamers" ? 1 : 0,
    initial: g.name.charAt(0),
    muted: g.slug === "living-in-japan",
  })),
  {
    id: "channel-dixlen",
    kind: "channel",
    title: "Dixlen",
    subtitle: "12,400 subscribers",
    unread: 1,
    initial: "D",
    muted: true,
  },
  {
    id: "ai-chatgpt",
    kind: "ai",
    title: "ChatGPT",
    subtitle: "AI assistant — ask me anything",
    unread: 0,
    initial: "",
  },
  {
    id: "ai-claude",
    kind: "ai",
    title: "Claude",
    subtitle: "AI assistant — ideas, writing, plans",
    unread: 0,
    initial: "",
  },
];

export function demoChatMeta(id: string): DemoChatMeta | undefined {
  return DEMO_CHAT_THREADS.find((t) => t.id === id);
}

/** Last seeded message of a thread, for the Messages list preview —
    including the sender, so group rows can prefix it ("Neko: …"). */
export function demoChatPreview(id: string): {
  body: string;
  at: string;
  sender: string | null;
} | null {
  const list = DEMO_MESSAGES[id];
  if (!list || list.length === 0) return null;
  const last = list[list.length - 1];
  return {
    body: last.body,
    at: last.created_at,
    sender: last.sender?.display_name ?? last.sender?.username ?? null,
  };
}

/** Pinned message per thread (Telegram's pinned bar). Demo only;
    the real backend has no pin column yet. */
export const DEMO_PINNED_MESSAGES: Record<string, { messageId: string; body: string }> = {
  "conv-neko": { messageId: "m-n5", body: "Can you stream the new game?" },
  "group-cosplayers-of-the-world": {
    messageId: "m-gc1",
    body: "Sewing night is on for Friday — bring whatever you're working on.",
  },
  "channel-dixlen": {
    messageId: "m-ch3",
    body: "This weekend: the Retro Speedrun Marathon starts Saturday at 12:00 PM.",
  },
};

/** Every thread id the static export must prerender under /messages/:id. */
export const DEMO_THREAD_IDS: string[] = [
  ...DEMO_CONVERSATIONS.map((c) => c.id),
  ...DEMO_CHAT_THREADS.map((t) => t.id),
];

// Canned replies so an AI chat answers back in the demo (demo only —
// the real AI backends are a separate track). Rotated by message count.
export const DEMO_AI_REPLIES: Record<"chatgpt" | "claude", string[]> = {
  chatgpt: [
    "Good question — here's a short version: keep it simple, keep it yours, and post when your people are actually online.",
    "I can draft that for you. Want it playful, or straight to the point?",
    "Done — and if you want, I can make a shorter version for the caption and a longer one for the post itself.",
  ],
  claude: [
    "Here's how I'd think about it: start with what your audience already loves, then add one new thing — not five.",
    "I can sketch that out as a plan if you want — three steps, nothing overwhelming.",
    "That works. Want me to turn it into a checklist you can tick off as you go?",
  ],
};

// ---------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------

function notification(
  id: string,
  type: string,
  actorUsername: string,
  preview: string,
  createdAt: string,
  isRead: boolean,
  refType?: string,
  refId?: string,
): NotificationView {
  return {
    id,
    type,
    actor: demoAuthor(actorUsername),
    ref_type: refType ?? null,
    ref_id: refId ?? null,
    preview,
    is_read: isRead,
    created_at: createdAt,
  };
}

export const DEMO_NOTIFICATIONS: NotificationView[] = [
  notification(
    "n1",
    "comment",
    "nick",
    "Nick Grissom posted a comment on your status update",
    "2026-12-01T15:52:00Z",
    false,
    "post",
    "p3",
  ),
  notification(
    "n2",
    "reaction",
    "sarah",
    "Sarah Diamond left a like reaction on your status update",
    "2026-12-01T13:05:00Z",
    false,
    "post",
    "p5",
  ),
  notification(
    "n3",
    "comment",
    "dex",
    "Destroy Dex posted a comment on your photo",
    "2026-12-01T12:48:00Z",
    false,
    "post",
    "p5",
  ),
  notification(
    "n4",
    "reaction",
    "goo",
    "The Green Goo left a love reaction on your status update",
    "2026-12-01T09:15:00Z",
    true,
    "post",
    "p7",
  ),
  notification(
    "n5",
    "comment",
    "neko",
    "Neko Bebop posted a comment on your status update",
    "2026-12-01T12:48:00Z",
    true,
    "post",
    "p5",
  ),
];

// ---------------------------------------------------------------------
// Marketplace
// ---------------------------------------------------------------------

export interface MarketplaceProduct {
  id: string;
  slug: string;
  name: string;
  seller: string;
  seller_username: string;
  price: number;
  category: string;
  rating: number;
  sales: number;
  description: string;
  license: string;
  created_at: string;
}

export const DEMO_PRODUCTS: MarketplaceProduct[] = [
  {
    id: "prod-1",
    slug: "twitch-stream-ui-pack",
    name: "Twitch Stream UI Pack",
    seller: "Neko Bebop",
    seller_username: "neko",
    price: 12,
    category: "Stream UI",
    rating: 4.9,
    sales: 132,
    description:
      "A complete stream overlay set for Twitch: webcam frame, alerts, panels and screens, all in one matching violet set. Drop the files into OBS and go live.",
    license: "Regular License",
    created_at: "2026-10-04T10:00:00Z",
  },
  {
    id: "prod-2",
    slug: "gaming-coin-badges-pack",
    name: "Gaming Coin Badges Pack",
    seller: "Neko Bebop",
    seller_username: "neko",
    price: 6,
    category: "Badges",
    rating: 4.8,
    sales: 98,
    description:
      "24 coin-style subscriber badges in bronze, silver and gold. Sized for Twitch and Discord, with the source files included.",
    license: "Regular License",
    created_at: "2026-10-11T10:00:00Z",
  },
  {
    id: "prod-3",
    slug: "twitch-stream-ui-pack-pro",
    name: "Twitch Stream UI Pack · Pro",
    seller: "Neko Bebop",
    seller_username: "neko",
    price: 26,
    category: "Stream UI",
    rating: 5.0,
    sales: 54,
    description:
      "Everything in the Stream UI Pack, plus animated alerts, a starting-soon screen, a BRB screen and three extra color themes.",
    license: "Regular License",
    created_at: "2026-11-02T10:00:00Z",
  },
  {
    id: "prod-4",
    slug: "cozy-stream-overlay-pack",
    name: "Cozy Stream Overlay Pack",
    seller: "Sarah Diamond",
    seller_username: "sarah",
    price: 15,
    category: "Overlays",
    rating: 4.7,
    sales: 41,
    description:
      "Warm, quiet overlays for chill streams: a soft frame, a chat box and a just-chatting screen. No flashing lights, no clutter.",
    license: "Regular License",
    created_at: "2026-11-09T10:00:00Z",
  },
  {
    id: "prod-5",
    slug: "retro-emote-pack",
    name: "Retro Emote Pack",
    seller: "Destroy Dex",
    seller_username: "dex",
    price: 7,
    category: "Emotes",
    rating: 4.9,
    sales: 210,
    description:
      "18 pixel-art emotes from the 16-bit era: hearts, hype, rage and the classic game-over. Ready for Twitch and Discord.",
    license: "Regular License",
    created_at: "2026-09-18T10:00:00Z",
  },
  {
    id: "prod-6",
    slug: "pixel-avatar-pack",
    name: "Pixel Avatar Pack",
    seller: "Bearded Wonder",
    seller_username: "bearded",
    price: 9,
    category: "Avatars",
    rating: 4.6,
    sales: 67,
    description:
      "12 hand-drawn pixel avatars with matching banners. Pick one, or mix and match the parts to make your own.",
    license: "Regular License",
    created_at: "2026-10-21T10:00:00Z",
  },
  {
    id: "prod-7",
    slug: "lofi-stream-screens",
    name: "Lo-fi Stream Screens",
    seller: "Sarah Diamond",
    seller_username: "sarah",
    price: 18,
    category: "Overlays",
    rating: 4.8,
    sales: 33,
    description:
      "Starting, ending and intermission screens for lo-fi streams, with a matching offline banner. Calm colors, clean type.",
    license: "Regular License",
    created_at: "2026-11-20T10:00:00Z",
  },
  {
    id: "prod-8",
    slug: "quest-badge-set",
    name: "Quest Badge Set",
    seller: "Marina",
    seller_username: "marina",
    price: 4,
    category: "Badges",
    rating: 4.9,
    sales: 150,
    description:
      "A set of 10 quest badges for your profile or stream: first post, streak, speedrun, collector and more.",
    license: "Regular License",
    created_at: "2026-11-25T10:00:00Z",
  },
];

export function demoProduct(slug: string): MarketplaceProduct {
  const p = DEMO_PRODUCTS.find((x) => x.slug === slug);
  if (!p) throw new ApiError(`No product with that address`, 404);
  return p;
}

// The cart Marina starts with in the demo — the three items from the
// original preview. 12 + 6 + 26 = 44.00 (the old hand-made demo wrongly
// showed $60.00).
export const DEMO_CART_INITIAL: { productId: string; qty: number }[] = [
  { productId: "prod-1", qty: 1 },
  { productId: "prod-2", qty: 1 },
  { productId: "prod-3", qty: 1 },
];

export function cartTotal(items: { productId: string; qty: number }[]): number {
  return items.reduce((sum, item) => {
    const p = DEMO_PRODUCTS.find((x) => x.id === item.productId);
    return sum + (p ? p.price * item.qty : 0);
  }, 0);
}

// ---------------------------------------------------------------------
// Gamification: badges, quests, credits
// ---------------------------------------------------------------------

export interface DemoBadge {
  id: string;
  name: string;
  desc: string;
  unlocked: boolean;
  progress?: string;
}

export const DEMO_BADGES: DemoBadge[] = [
  { id: "first-post", name: "First Post", desc: "Publish your first post", unlocked: true },
  { id: "century-club", name: "Century Club", desc: "Reach 100 points", unlocked: true },
  { id: "profile-complete", name: "Profile Complete", desc: "Fill in all your profile information fields", unlocked: true },
  { id: "stream-verified", name: "Stream Verified", desc: "Link a stream that was verified by the staff", unlocked: true },
  { id: "group-explorer", name: "Group Explorer", desc: "Join and post in 20 different groups", unlocked: false, progress: "3 of 20 groups" },
  { id: "social-butterfly", name: "Social Butterfly", desc: "Link at least 8 social networks to your profile", unlocked: false, progress: "2 of 8 networks" },
  { id: "daily-streak", name: "Daily Streak", desc: "Post every day for at least 30 days in a row", unlocked: false, progress: "6 of 30 days" },
  { id: "pollster", name: "Pollster", desc: "Create and post your first poll", unlocked: false, progress: "0 of 1 polls" },
  { id: "shopkeeper", name: "Shopkeeper", desc: "Upload at least 10 items in your shop", unlocked: false, progress: "1 of 10 items" },
  { id: "quest-master", name: "Quest Master", desc: "Successfully complete at least 10 quests at 100%", unlocked: false, progress: "2 of 10 quests" },
];

export interface DemoQuest {
  id: string;
  name: string;
  desc: string;
  reward: number;
  done: number;
  total: number;
}

export const DEMO_QUESTS: DemoQuest[] = [
  { id: "q1", name: "Say hello", desc: "Post your first status update", reward: 10, done: 1, total: 1 },
  { id: "q2", name: "Join the clubs", desc: "Join 3 groups", reward: 15, done: 3, total: 3 },
  { id: "q3", name: "Get noticed", desc: "Collect 10 reactions on your posts", reward: 10, done: 10, total: 10 },
  { id: "q4", name: "Join the conversation", desc: "Comment on 5 posts", reward: 10, done: 3, total: 5 },
  { id: "q5", name: "Open a shop", desc: "Upload your first item to the marketplace", reward: 20, done: 1, total: 1 },
  { id: "q6", name: "On the way up", desc: "Reach 200 points", reward: 25, done: 162, total: 200 },
  { id: "q7", name: "Finish your profile", desc: "Fill in all 6 profile fields", reward: 15, done: 5, total: 6 },
  { id: "q8", name: "Bring a friend", desc: "Invite a friend to Dixlen", reward: 30, done: 0, total: 1 },
];

export interface CreditEntry {
  id: string;
  label: string;
  points: number;
  created_at: string;
}

export const DEMO_CREDIT_LEDGER: CreditEntry[] = [
  { id: "cr1", label: "Posted in Cosplayers of the World", points: 10, created_at: "2026-12-01T12:30:00Z" },
  { id: "cr2", label: "Thoughtful comment on Neko Bebop's video", points: 5, created_at: "2026-12-01T12:48:00Z" },
  { id: "cr3", label: "Thoughtful comment on Destroy Dex's speedrun", points: 5, created_at: "2026-12-01T14:20:00Z" },
  { id: "cr4", label: "Helpful answer in Cosplayers of the World", points: 15, created_at: "2026-12-01T13:05:00Z" },
  { id: "cr5", label: "Quest complete: Join the clubs", points: 15, created_at: "2026-11-30T18:10:00Z" },
  { id: "cr6", label: "Posted in Retro Gamers", points: 10, created_at: "2026-11-30T15:33:00Z" },
  { id: "cr7", label: "Welcomed a new member", points: 10, created_at: "2026-11-25T10:00:00Z" },
];

// ---------------------------------------------------------------------
// Events, streams, blog
// ---------------------------------------------------------------------

export interface DemoEvent {
  id: string;
  title: string;
  group: string;
  group_slug: string;
  day: number;
  month: string;
  time: string;
  going: number;
  desc: string;
}

export const DEMO_EVENTS: DemoEvent[] = [
  {
    id: "ev1",
    title: "Cosplay Sewing Night",
    group: "Cosplayers of the World",
    group_slug: "cosplayers-of-the-world",
    day: 5,
    month: "December",
    time: "6:00 PM",
    going: 24,
    desc: "Bring a project, share a table, and finish that costume before the convention.",
  },
  {
    id: "ev2",
    title: "Indie Music Listening Party",
    group: "Indie Music Club",
    group_slug: "indie-music-club",
    day: 12,
    month: "December",
    time: "7:00 PM",
    going: 31,
    desc: "We listen to the month's new tracks together and vote for the club favorite.",
  },
  {
    id: "ev3",
    title: "Retro Speedrun Marathon",
    group: "Retro Gamers",
    group_slug: "retro-gamers",
    day: 19,
    month: "December",
    time: "12:00 PM",
    going: 58,
    desc: "Twelve hours, six games, one charity goal. Runners sign up in the group.",
  },
  {
    id: "ev4",
    title: "Street Art Walk",
    group: "Street Artists",
    group_slug: "street-artists",
    day: 20,
    month: "December",
    time: "10:00 AM",
    going: 17,
    desc: "A slow walk through the new murals downtown, cameras welcome.",
  },
];

export interface DemoStream {
  id: string;
  username: string;
  title: string;
  game: string;
  viewers: number;
  live: boolean;
}

export const DEMO_STREAMS: DemoStream[] = [
  { id: "st1", username: "neko", title: "Court Striker GO — Outlaws expansion", game: "Court Striker GO", viewers: 1240, live: true },
  { id: "st2", username: "sarah", title: "Retro unboxing night", game: "Just Chatting", viewers: 860, live: true },
  { id: "st3", username: "dex", title: "Speedrun practice — any% attempts", game: "Retro Classic", viewers: 430, live: true },
  { id: "st4", username: "bearded", title: "Workshop build — new desk", game: "Makers & Crafting", viewers: 210, live: true },
  { id: "st5", username: "marina", title: "Cosplay sewing stream", game: "Makers & Crafting", viewers: 0, live: false },
];

export interface DemoBlogPost {
  slug: string;
  title: string;
  author: string;
  created_at: string;
  minutes: number;
  excerpt: string;
  body: string[];
}

export const DEMO_BLOG_POSTS: DemoBlogPost[] = [
  {
    slug: "how-we-built-the-feed",
    title: "How we built Dixlen's feed",
    author: "marina",
    created_at: "2026-12-01T09:00:00Z",
    minutes: 4,
    excerpt: "The feed is the front door of Dixlen. Here is how it works, and why it shows your friends first.",
    body: [
      "The feed is the front door of Dixlen. When you open the app, the first thing you see is what your friends have been up to — not an algorithm's guess about what will keep you scrolling, but the people you actually chose to follow.",
      "Every post carries its reactions with it. Six reactions, no downvote pile-ons, and the counts are honest: a like is a like, and a love is a love. Comments thread one level deep, so a conversation stays readable instead of collapsing into a maze.",
      "Under the hood the feed is simple on purpose. Posts load newest first, twenty at a time, and the server renders the first page into the HTML so it shows up even on a slow connection. Everything else — reactions, comments, new posts — happens live, in place.",
    ],
  },
  {
    slug: "cosplay-on-a-budget",
    title: "Cosplay on a budget: 5 tips",
    author: "neko",
    created_at: "2026-11-28T14:00:00Z",
    minutes: 6,
    excerpt: "Good cosplay doesn't need a big budget. It needs patience, thrift stores and a hot glue gun.",
    body: [
      "Good cosplay doesn't need a big budget. It needs patience, thrift stores and a hot glue gun. Most of my best costumes cost less than a new game.",
      "First: start with the thrift store, not the fabric shop. A ten-dollar jacket, taken apart and rebuilt, beats fifty dollars of new fabric every time. Second: EVA foam is your best friend — a floor mat, a sharp knife and a heat gun will build you armor that looks like it cost a fortune.",
      "Third: finish one thing at a time. A finished simple costume always looks better than an ambitious one that's half done. Fourth: take photos in good light — golden hour forgives everything. And fifth: share the process, not just the result. The community loves a work-in-progress post.",
    ],
  },
  {
    slug: "why-retro-games-still-matter",
    title: "Why retro games still matter",
    author: "dex",
    created_at: "2026-11-24T11:00:00Z",
    minutes: 5,
    excerpt: "Old games are short, hard and honest. That's exactly why people keep coming back to them.",
    body: [
      "Old games are short, hard and honest. No daily quests, no battle pass, no patch that changes everything overnight. You put in a cartridge, you learn the game, and the game respects you for it.",
      "Speedrunning made me appreciate them even more. A game you can finish in ninety minutes still has a thousand hours of depth if you want to master it. The community around a twenty-year-old game is small, but everyone in it actually cares.",
      "If you still have your old cartridges, keep them. If you don't, the Retro Gamers group is a good place to start — someone there always has a spare.",
    ],
  },
];

export function demoBlogPost(slug: string): DemoBlogPost {
  const p = DEMO_BLOG_POSTS.find((x) => x.slug === slug);
  if (!p) throw new ApiError(`No blog post with that address`, 404);
  return p;
}

// ---------------------------------------------------------------------
// Forum topics (one board per group; topics live under /forums/:id)
// ---------------------------------------------------------------------

export interface DemoForumReply {
  id: string;
  author: string;
  body: string;
  created_at: string;
}

export interface DemoForumTopic {
  id: string;
  board: string;
  board_slug: string;
  title: string;
  author: string;
  body: string;
  replies: DemoForumReply[];
  created_at: string;
}

export const DEMO_TOPICS: DemoForumTopic[] = [
  {
    id: "t1",
    board: "Cosplayers of the World",
    board_slug: "cosplayers-of-the-world",
    title: "Best fabric for armor builds?",
    author: "neko",
    body: "I'm starting a new armor set and I keep going back and forth between EVA foam and Worbla. Foam is cheaper and lighter, Worbla holds detail better but costs a fortune. What has worked for you on big chest pieces?",
    replies: [
      { id: "r-t1-1", author: "marina", body: "Foam for the big flat pieces, Worbla only for the details. My last set was 90% foam and nobody could tell.", created_at: "2026-11-29T10:12:00Z" },
      { id: "r-t1-2", author: "tim", body: "Seconding this. Also: heat gun on low, and take your time sealing the foam or the paint cracks.", created_at: "2026-11-29T11:40:00Z" },
      { id: "r-t1-3", author: "bearded", body: "If it's your first armor, go all foam. You'll learn faster when a mistake costs two dollars instead of twenty.", created_at: "2026-11-29T15:02:00Z" },
    ],
    created_at: "2026-11-28T18:30:00Z",
  },
  {
    id: "t2",
    board: "Cosplayers of the World",
    board_slug: "cosplayers-of-the-world",
    title: "Convention photo thread — December",
    author: "marina",
    body: "Post your best shots from the December convention here. Group shots, details, behind the scenes — everything goes.",
    replies: [
      { id: "r-t2-1", author: "tim", body: "The group shot from Saturday is my favorite photo of the year. Uploading the full set tonight.", created_at: "2026-12-01T09:05:00Z" },
      { id: "r-t2-2", author: "neko", body: "That hallway lighting was unreal. Someone please tell me what lens that was.", created_at: "2026-12-01T10:22:00Z" },
    ],
    created_at: "2026-12-01T08:00:00Z",
  },
  {
    id: "t3",
    board: "Retro Gamers",
    board_slug: "retro-gamers",
    title: "Any% route discussion — new skip found?",
    author: "dex",
    body: "Someone in the marathon Discord is claiming a new skip that saves 40 seconds in world 3. I've tried it six times and I can't get it to trigger. Has anyone here pulled it off?",
    replies: [
      { id: "r-t3-1", author: "nick", body: "It's frame-perfect on the original hardware and much easier on emulator. The marathon rules say hardware only, so it might not even be legal for the run.", created_at: "2026-11-30T16:10:00Z" },
      { id: "r-t3-2", author: "dex", body: "That explains it. I'll practice it anyway — even if it's not marathon-legal, it's fun.", created_at: "2026-11-30T17:44:00Z" },
      { id: "r-t3-3", author: "goo", body: "Forty seconds is forty seconds. Keep grinding.", created_at: "2026-11-30T19:02:00Z" },
    ],
    created_at: "2026-11-30T12:00:00Z",
  },
  {
    id: "t4",
    board: "Indie Music Club",
    board_slug: "indie-music-club",
    title: "Share your December playlist",
    author: "sarah",
    body: "December playlist thread! One rule: at least one track has to be from a band with fewer than 1,000 listeners. Go.",
    replies: [
      { id: "r-t4-1", author: "tim", body: "My pick is a bedroom recording from a band in Busan. 300 listeners. It will break your heart in the best way.", created_at: "2026-12-01T07:30:00Z" },
      { id: "r-t4-2", author: "marina", body: "Adding everything in this thread to my queue. The listening party is going to be great.", created_at: "2026-12-01T11:15:00Z" },
    ],
    created_at: "2026-11-30T09:00:00Z",
  },
];

export function demoTopic(id: string): DemoForumTopic {
  const t = DEMO_TOPICS.find((x) => x.id === id);
  if (!t) throw new ApiError(`No discussion with that address`, 404);
  return t;
}

// ---------------------------------------------------------------------
// Mutable session store (demo only)
//
// The tables above are the pristine seed. The live copies below are what
// mockRequest() mutates, so reacting, commenting, posting, following,
// joining and messaging all work inside the demo session. Mutations only
// happen in the browser after hydration — never during the static
// prerender — so the exported HTML stays stable.
// ---------------------------------------------------------------------

const PAGE_SIZE = 5;

const livePosts: PostView[] = DEMO_POSTS.map((p) => ({
  ...p,
  reaction_counts: { ...p.reaction_counts },
  poll: p.poll
    ? { ...p.poll, options: p.poll.options.map((o) => ({ ...o })) }
    : null,
  media: p.media ? { ...p.media } : null,
}));
const liveComments: Record<string, CommentView[]> = Object.fromEntries(
  Object.entries(DEMO_COMMENTS).map(([k, v]) => [k, v.map((c) => ({ ...c }))]),
);
const liveGroups: GroupView[] = DEMO_GROUPS.map((g) => ({ ...g }));
const liveGroupMembers: Record<string, GroupMemberView[]> = Object.fromEntries(
  Object.entries(DEMO_GROUP_MEMBERS).map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
);
const liveUsers = new Map<string, ProfileView>(
  DEMO_USERS.map((u) => [u.username, { ...u }]),
);
const liveMe: MeView = { ...DEMO_ME };
const liveConversations: ConversationView[] = DEMO_CONVERSATIONS.map((c) => ({ ...c }));
const liveMessages: Record<string, MessageView[]> = Object.fromEntries(
  Object.entries(DEMO_MESSAGES).map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
);
const followingSet = new Set<string>(DEMO_FOLLOWING);
const readSet = new Set<string>(
  DEMO_NOTIFICATIONS.filter((n) => n.is_read).map((n) => n.id),
);

function notFound(what: string): never {
  throw new ApiError(`No ${what} here`, 404);
}

function feedPage(
  posts: PostView[],
  beforeId?: string | null,
): { posts: PostView[]; next_before: string | null; next_before_id: string | null } {
  let start = 0;
  if (beforeId) {
    const idx = posts.findIndex((p) => p.id === beforeId);
    start = idx >= 0 ? idx + 1 : posts.length;
  }
  const page = posts.slice(start, start + PAGE_SIZE);
  const last = page[page.length - 1];
  const hasMore = start + PAGE_SIZE < posts.length;
  return {
    posts: page,
    next_before: hasMore && last ? last.created_at : null,
    next_before_id: hasMore && last ? last.id : null,
  };
}

export function demoFeedFirstPage(): {
  posts: PostView[];
  next_before: string | null;
  next_before_id: string | null;
} {
  return feedPage(DEMO_POSTS);
}

// ---------------------------------------------------------------------
// mockRequest — answers every api.* call in demo mode.
// Mirrors the real API's paths, shapes and error codes (404s included)
// so pages keep their existing loading / empty / not-found states.
// ---------------------------------------------------------------------

export async function mockRequest(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<unknown> {
  const method = options.method ?? "GET";
  const url = new URL(path, "http://demo.local");
  const parts = url.pathname.split("/").filter(Boolean);
  const q = url.searchParams;
  const body = (options.body ?? {}) as Record<string, unknown>;
  const now = new Date().toISOString();
  const me = liveMe;

  // -- Auth -----------------------------------------------------------
  if (parts[0] === "auth" && parts[1] === "login" && method === "POST") {
    return {
      token: "demo",
      user: { id: me.id, username: me.username, email: me.email },
    };
  }
  if (parts[0] === "auth" && parts[1] === "register" && method === "POST") {
    return { user: { id: me.id, username: me.username, email: me.email } };
  }

  // -- Me -------------------------------------------------------------
  if (parts[0] === "me" && parts.length === 1 && method === "GET") {
    if (!options.token) throw new ApiError("Unauthorized", 401);
    return { ...me };
  }
  if (parts[0] === "me" && parts[1] === "profile" && method === "PATCH") {
    Object.assign(me, body);
    const u = liveUsers.get(me.username);
    if (u) Object.assign(u, body);
    return { ...me };
  }
  if (parts[0] === "me" && parts[1] === "following" && method === "GET") {
    return {
      following: [...followingSet]
        .map((u) => liveUsers.get(u))
        .filter((u): u is ProfileView => !!u),
    };
  }
  if (parts[0] === "me" && parts[1] === "followers" && method === "GET") {
    return {
      followers: DEMO_FOLLOWERS.map((u) => liveUsers.get(u)).filter(
        (u): u is ProfileView => !!u,
      ),
    };
  }
  if (parts[0] === "me" && parts[1] === "following" && parts[2] && method === "GET") {
    return { following: followingSet.has(decodeURIComponent(parts[2])) };
  }

  // -- Profiles -------------------------------------------------------
  if (parts[0] === "profiles" && parts[1] && method === "GET") {
    const u = liveUsers.get(decodeURIComponent(parts[1]));
    if (!u) notFound("member");
    return { ...u };
  }

  // -- Feed / posts ---------------------------------------------------
  if (parts[0] === "feed" && method === "GET") {
    return feedPage(livePosts, q.get("before_id"));
  }
  if (parts[0] === "posts" && parts.length === 1 && method === "POST") {
    const created: PostView = {
      id: `p-${Date.now()}`,
      author: demoAuthor(me.username),
      group_id: (body.group_id as string | undefined) ?? null,
      body: String(body.body ?? ""),
      image_url: (body.image_url as string | undefined) ?? null,
      visibility: "public",
      reaction_counts: {},
      my_reaction: null,
      comments_count: 0,
      created_at: now,
      media: null,
      poll: null,
    };
    livePosts.unshift(created);
    liveComments[created.id] = [];
    me.points += 10;
    me.posts_count += 1;
    return created;
  }
  if (parts[0] === "posts" && parts[1] && parts.length === 2 && method === "GET") {
    const p = livePosts.find((x) => x.id === parts[1]);
    if (!p) notFound("post");
    return { post: { ...p }, comments: liveComments[p.id] ?? [] };
  }
  if (
    parts[0] === "posts" &&
    parts[1] &&
    parts[2] === "reactions" &&
    method === "POST"
  ) {
    const p = livePosts.find((x) => x.id === parts[1]);
    if (!p) notFound("post");
    const reaction = String(body.reaction ?? "");
    if (p.my_reaction !== reaction) {
      if (p.my_reaction) {
        p.reaction_counts[p.my_reaction] = Math.max(
          0,
          (p.reaction_counts[p.my_reaction] ?? 1) - 1,
        );
      }
      p.reaction_counts[reaction] = (p.reaction_counts[reaction] ?? 0) + 1;
      p.my_reaction = reaction;
    }
    return {
      post_id: p.id,
      my_reaction: p.my_reaction,
      reaction_counts: { ...p.reaction_counts },
    };
  }
  if (
    parts[0] === "posts" &&
    parts[1] &&
    parts[2] === "comments" &&
    method === "POST"
  ) {
    const p = livePosts.find((x) => x.id === parts[1]);
    if (!p) notFound("post");
    const created: CommentView = {
      id: `c-${Date.now()}`,
      post_id: p.id,
      parent_id: (body.parent_id as string | undefined) ?? null,
      author: demoAuthor(me.username),
      body: String(body.body ?? ""),
      created_at: now,
    };
    (liveComments[p.id] ??= []).push(created);
    p.comments_count += 1;
    me.points += 2;
    return created;
  }

  // -- Follows --------------------------------------------------------
  if (parts[0] === "follows" && parts[1] && method === "POST") {
    const username = decodeURIComponent(parts[1]);
    const target = liveUsers.get(username);
    if (!target) notFound("member");
    followingSet.add(username);
    target.followers_count += 1;
    return { following: true, followers_count: target.followers_count };
  }
  if (parts[0] === "follows" && parts[1] && method === "DELETE") {
    const username = decodeURIComponent(parts[1]);
    const target = liveUsers.get(username);
    if (!target) notFound("member");
    followingSet.delete(username);
    target.followers_count = Math.max(0, target.followers_count - 1);
    return { following: false };
  }

  // -- Members --------------------------------------------------------
  if (parts[0] === "members" && method === "GET") {
    const needle = (q.get("q") ?? "").toLowerCase();
    const all = [...liveUsers.values()].filter(
      (u) =>
        !needle ||
        u.username.toLowerCase().includes(needle) ||
        (u.display_name ?? "").toLowerCase().includes(needle),
    );
    return { members: all, total: all.length };
  }

  // -- Groups ---------------------------------------------------------
  if (parts[0] === "groups" && parts.length === 1 && method === "GET") {
    const needle = (q.get("q") ?? "").toLowerCase();
    let list = liveGroups.filter(
      (g) =>
        !needle ||
        g.name.toLowerCase().includes(needle) ||
        (g.description ?? "").toLowerCase().includes(needle),
    );
    const sort = q.get("sort");
    if (sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "members")
      list = [...list].sort((a, b) => b.members_count - a.members_count);
    return { groups: list };
  }
  if (parts[0] === "groups" && parts.length === 1 && method === "POST") {
    const name = String(body.name ?? "Untitled group");
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const created: GroupView = {
      id: `g-${slug}`,
      slug,
      name,
      description: (body.description as string | undefined) ?? null,
      tag: (body.tag as string | undefined) ?? null,
      cover_url: null,
      visibility: (body.visibility as string | undefined) ?? "public",
      owner: demoAuthor(me.username),
      members_count: 1,
      posts_count: 0,
      is_member: true,
      created_at: now,
    };
    liveGroups.unshift(created);
    liveGroupMembers[slug] = [{ profile: { ...me }, role: "admin" }];
    return created;
  }
  if (parts[0] === "groups" && parts[1] && parts.length === 2 && method === "GET") {
    const g = liveGroups.find((x) => x.slug === decodeURIComponent(parts[1]));
    if (!g) notFound("group");
    return { ...g };
  }
  if (
    parts[0] === "groups" &&
    parts[1] &&
    parts[2] === "join" &&
    (method === "POST" || method === "DELETE")
  ) {
    const g = liveGroups.find((x) => x.slug === decodeURIComponent(parts[1]));
    if (!g) notFound("group");
    const joining = method === "POST";
    g.is_member = joining;
    g.members_count = Math.max(0, g.members_count + (joining ? 1 : -1));
    const members = liveGroupMembers[g.slug] ?? [];
    if (joining && !members.some((m) => m.profile.username === me.username)) {
      members.unshift({ profile: { ...me }, role: "member" });
    } else if (!joining) {
      liveGroupMembers[g.slug] = members.filter(
        (m) => m.profile.username !== me.username,
      );
    }
    return { is_member: g.is_member, members_count: g.members_count };
  }
  if (parts[0] === "groups" && parts[1] && parts[2] === "members" && method === "GET") {
    const g = liveGroups.find((x) => x.slug === decodeURIComponent(parts[1]));
    if (!g) notFound("group");
    return { members: liveGroupMembers[g.slug] ?? [] };
  }
  if (parts[0] === "groups" && parts[1] && parts[2] === "feed" && method === "GET") {
    const g = liveGroups.find((x) => x.slug === decodeURIComponent(parts[1]));
    if (!g) notFound("group");
    return feedPage(
      livePosts.filter((p) => p.group_id === g.id),
      q.get("before_id"),
    );
  }
  if (parts[0] === "groups" && parts[1] && parts[2] === "topics" && method === "GET") {
    const slug = decodeURIComponent(parts[1]);
    return {
      topics: DEMO_TOPICS.filter((t) => t.board_slug === slug).map((t) => ({
        ...t,
        replies: t.replies.length,
      })),
    };
  }

  // -- Conversations --------------------------------------------------
  if (parts[0] === "conversations" && parts.length === 1 && method === "GET") {
    return { conversations: liveConversations };
  }
  if (parts[0] === "conversations" && parts.length === 1 && method === "POST") {
    const username = String(body.username ?? "");
    const other = liveUsers.get(username);
    if (!other) notFound("member");
    let conv = liveConversations.find((c) => c.other_user.username === username);
    if (!conv) {
      conv = {
        id: `conv-${username}`,
        other_user: demoAuthor(username),
        last_body: null,
        last_at: null,
        unread_count: 0,
        created_at: now,
      };
      liveConversations.unshift(conv);
      liveMessages[conv.id] = [];
    }
    return { ...conv };
  }
  if (parts[0] === "conversations" && parts[1] && parts[2] === "messages" && method === "GET") {
    return { messages: liveMessages[parts[1]] ?? [] };
  }
  if (parts[0] === "conversations" && parts[1] && parts[2] === "messages" && method === "POST") {
    const conv = liveConversations.find((c) => c.id === parts[1]);
    const created: MessageView = {
      id: `msg-${Date.now()}`,
      conversation_id: parts[1],
      sender_id: me.id,
      sender: demoAuthor(me.username),
      body: String(body.body ?? ""),
      created_at: now,
    };
    if (conv) {
      (liveMessages[conv.id] ??= []).push(created);
      conv.last_body = created.body;
      conv.last_at = now;
      conv.updated_at = now;
      return created;
    }
    // Group / channel / AI threads are not DMs — they have no row in
    // liveConversations, but they do have a seeded thread in
    // liveMessages (see DEMO_MESSAGES). Sending into one appends here.
    const meta = demoChatMeta(parts[1]);
    if (!meta) notFound("conversation");
    (liveMessages[parts[1]] ??= []).push(created);
    // AI chats answer back in the demo (canned replies, rotated by
    // message count — the real AI backends are a separate track).
    if (meta.kind === "ai") {
      const kind = parts[1] === "ai-chatgpt" ? "chatgpt" : "claude";
      const replies = DEMO_AI_REPLIES[kind];
      const reply: MessageView = {
        id: `msg-${Date.now()}-ai`,
        conversation_id: parts[1],
        sender_id: aiAuthor(kind).id,
        sender: aiAuthor(kind),
        body: replies[(liveMessages[parts[1]].length - 1) % replies.length],
        created_at: now,
      };
      liveMessages[parts[1]].push(reply);
    }
    return created;
  }

  // -- Notifications --------------------------------------------------
  if (parts[0] === "notifications" && method === "GET" && parts.length === 1) {
    const notifications = DEMO_NOTIFICATIONS.map((n) => ({
      ...n,
      is_read: n.is_read || readSet.has(n.id),
    }));
    return {
      notifications,
      unread_count: notifications.filter((n) => !n.is_read).length,
    };
  }
  if (parts[0] === "notifications" && parts[1] === "read-all" && method === "POST") {
    DEMO_NOTIFICATIONS.forEach((n) => readSet.add(n.id));
    return { ok: true };
  }
  if (parts[0] === "notifications" && parts[1] && parts[2] === "read" && method === "POST") {
    readSet.add(parts[1]);
    return { ok: true };
  }

  // -- Search ---------------------------------------------------------
  if (parts[0] === "search" && method === "GET") {
    const needle = (q.get("q") ?? "").toLowerCase();
    const type = q.get("type") ?? "all";
    const limit = Number(q.get("limit") ?? 10);
    const users =
      type === "all" || type === "users"
        ? [...liveUsers.values()]
            .filter(
              (u) =>
                u.username.toLowerCase().includes(needle) ||
                (u.display_name ?? "").toLowerCase().includes(needle),
            )
            .slice(0, limit)
        : [];
    const groups =
      type === "all" || type === "groups"
        ? liveGroups
            .filter((g) => g.name.toLowerCase().includes(needle))
            .slice(0, limit)
        : [];
    const posts =
      type === "all" || type === "posts"
        ? livePosts.filter((p) => p.body.toLowerCase().includes(needle)).slice(0, limit)
        : [];
    return { users, groups, posts };
  }

  throw new ApiError(`Demo has no mock for ${method} ${path}`, 404);
}

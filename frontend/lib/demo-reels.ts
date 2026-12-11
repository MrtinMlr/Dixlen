import { demoAuthor } from "./demo-data";
import type { AuthorView } from "./api";

// Demo reels. Dixlen has no local video assets and no video backend
// yet, so each reel is an animated media surface (existing artwork
// with a slow pan) plus real scroll/sheet/interaction behaviour.
// Do not hotlink external videos here.
export interface ReelComment {
  id: string;
  author: AuthorView;
  text: string;
  time: string;
  likes: number;
  replies: number;
}

export interface DemoReel {
  id: string;
  author: AuthorView;
  headline: string;
  caption: string;
  image: string;
  duration: number; // seconds, drives the progress bar
  likes: number;
  reposts: number;
  shares: number;
  saves: number;
  friend: boolean;
  comments: ReelComment[];
}

function comment(
  id: string,
  username: string,
  text: string,
  time: string,
  likes: number,
  replies: number,
): ReelComment {
  return { id, author: demoAuthor(username), text, time, likes, replies };
}

export const DEMO_REELS: DemoReel[] = [
  {
    id: "reel-marina-cosplay",
    author: demoAuthor("marina"),
    headline: "The costume took 40 hours. The wig took 4.",
    caption: "Final fitting before the convention. Full build log is on my profile.",
    image: "/vk/avatars/13.jpg",
    duration: 18,
    likes: 1284,
    reposts: 96,
    shares: 214,
    saves: 531,
    friend: true,
    comments: [
      comment("c1", "neko", "The wig work is actually unfair, teach us", "2h", 398, 24),
      comment("c2", "sarah", "40 hours well spent, this is your best one yet", "2h", 261, 12),
      comment("c3", "tim", "Shooting this at the con, no arguments", "1h", 148, 8),
      comment("c4", "dex", "bro was sewing at 3am for this", "44m", 512, 31),
    ],
  },
  {
    id: "reel-dex-speedrun",
    author: demoAuthor("dex"),
    headline: "If this cartridge is older than you, be quiet",
    caption: "World record pace until the last jump. We do not talk about the last jump.",
    image: "/vk/avatars/08.jpg",
    duration: 24,
    likes: 8024,
    reposts: 640,
    shares: 1204,
    saves: 2980,
    friend: true,
    comments: [
      comment("c5", "marina", "the last jump took years off my life", "3w", 39800, 60),
      comment("c6", "nick", "This guy was born in 04", "3w", 100000, 88),
      comment("c7", "goo", "holy gathering of the uncs", "3w", 6628, 44),
      comment("c8", "bearded", "Thats not even the hard part", "3w", 5844, 288),
    ],
  },
  {
    id: "reel-sarah-retro",
    author: demoAuthor("sarah"),
    headline: "Unboxing a console older than my channel",
    caption: "Sealed since 2005. Yes, I opened it. No, I have no regrets.",
    image: "/vk/avatars/10.jpg",
    duration: 21,
    likes: 3412,
    reposts: 188,
    shares: 402,
    saves: 1107,
    friend: false,
    comments: [
      comment("c9", "dex", "You opened a sealed one. On camera. Bold.", "5h", 904, 41),
      comment("c10", "marina", "the seal peel sound should be illegal", "4h", 733, 19),
      comment("c11", "alice", "Instant save, my dad had this exact one", "3h", 210, 6),
    ],
  },
  {
    id: "reel-neko-stream",
    author: demoAuthor("neko"),
    headline: "Chat picked the character. Chat regrets it.",
    caption: "Ranked grind, day 12. The comeback at the end is real.",
    image: "/vk/avatars/03.jpg",
    duration: 16,
    likes: 5920,
    reposts: 311,
    shares: 768,
    saves: 1430,
    friend: true,
    comments: [
      comment("c12", "goo", "chat has never once been right", "1d", 2204, 97),
      comment("c13", "nick", "That comeback was scripted and I do not care", "1d", 1310, 52),
      comment("c14", "sarah", "Day 12 and still smiling, respect", "20h", 640, 14),
    ],
  },
  {
    id: "reel-tim-photo",
    author: demoAuthor("tim"),
    headline: "Golden hour does all the work",
    caption: "One lens, one rooftop, zero filters. Settings in the comments.",
    image: "/landing-community.jpg",
    duration: 14,
    likes: 1966,
    reposts: 84,
    shares: 156,
    saves: 2210,
    friend: false,
    comments: [
      comment("c15", "marina", "settings please, asking for my whole camera roll", "6h", 388, 22),
      comment("c16", "bearded", "Zero filters is the flex here", "5h", 201, 9),
      comment("c17", "bob", "saved. one day I will own a rooftop", "2h", 97, 3),
    ],
  },
  {
    id: "reel-bearded-build",
    author: demoAuthor("bearded"),
    headline: "The workshop is finally clean. For one day.",
    caption: "New bench build, start to finish. Tomorrow it gets messy again.",
    image: "/vk/avatars/01.jpg",
    duration: 20,
    likes: 874,
    reposts: 41,
    shares: 98,
    saves: 460,
    friend: false,
    comments: [
      comment("c18", "tim", "One day is generous and we both know it", "8h", 176, 11),
      comment("c19", "dex", "bench looks sturdy enough for my CRT collection", "7h", 143, 7),
      comment("c20", "alice", "The before shot hurt to look at", "4h", 88, 4),
    ],
  },
];

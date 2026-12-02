# Dixlen design fidelity + modernization — audit 2026-12-03

Martin's verdict (2026-12-03 00:43–00:50, on his phone): the demo "doesn't feel
like other social networks" — the design differs from BOTH Instagram/Telegram
AND from Vikinger itself. This file is the audit the fix pass works from.

Reference: `docs/design-ref/TOKENS.md` + screenshots `11-newsfeed.png`,
`12-profile.png`, `13-members.png`, `14-groups.png` (Vikinger) and modern
Instagram/Telegram patterns (quiet chrome, single-column mobile feed,
icon action rows, flush bottom nav).

## Direction (unslop five lines)

- **Product:** A community where people who share what they love post, gather
  in groups, and level up together.
- **Character:** vivid, playful, a little competitive.
- **World:** a game arcade — bright violet and cyan, hex badges, levels,
  quests, points.
- **Moments:** (1) the per-page banner — violet→cyan hex field with its flat
  illustration; (2) the hex avatar with its gradient progress ring and dark
  level badge.
- **Signature:** the pointy-top hexagon — avatars, badges, logo, all hexagons,
  always with the violet→cyan ring.

Resolution of the tension: **Vikinger's bones and color, with 2026 manners.**
Keep the template's structure and color (violet header, cyan highlights, hex
avatars, 3-column feed, banners); bring modern cleanliness through craft
(4px rhythm, quiet surfaces, no placeholder widgets, icon action rows,
flush mobile nav). Caps micro-labels (POSTS, COMPLETED…) are kept — they are
the template's voice, not slop.

## A. Divergences from Vikinger itself

- A1. Header 64px; template 80px desktop / 60px mobile. (`Header.tsx h-16`,
  `Shell.tsx pt-16`, rails `top-16`.)
- A2. Header logo: small cyan hex "D" + "Dixlen" wordmark. Template: 80×80
  cyan-dark logo block with white mark, no wordmark. (Wordmark kept — brand.)
- A3. Left-rail active state: quiet violet surface step. Template: cyan
  rounded tile + cyan shadow, white icon.
- A4. Right rail: no cyan chat tile at the bottom.
- A5. Banners: flat solid violet, no illustration, no hex pattern. Template:
  violet→cyan gradient + hex-pattern image + per-page illustration (monitor /
  newsfeed, people / members, globe / groups). (Forums page already does
  gradient + `HexPattern` — the in-repo reference.)
- A6. Feed filter tabs missing: All Updates / Mentions / Friends / Groups /
  Blog Posts. Composer has only a single "Status" tab; template has
  Status / Blog Post / Poll.
- A7. Profile Completion ring: solid #615DFA stroke. Template: violet→cyan
  gradient arc.
- A8. Stats Box: points card duplicating the left "Your rank" card.
  Template: 87.365 Profile Views +3.2% + line graph.
- A9. Reactions Received widget missing from the right column. Template:
  4 quadrants with colored circle icons (Like 12.642 / Loves 8.913 /
  Dislikes 945 / Happy 7.034).
- A10. Post footer: 6 inline emoji pill buttons + "N reactions". Template:
  React! / Comment / Share text actions + 8-emoji picker. (API has 6
  reaction keys, not 8 — Dislike/Happy absent from `backend/src/validation.rs`;
  adding them is a backend decision, not fixed here.)
- A11. Groups cards: 96px flat tinted cover with a big letter (template:
  photo cover); stats as one muted line (template: 3 stat columns);
  no "Most Members" sort tab; no member hexes row (no data — honestly omitted).
- A12. Members cards: no cover, no level badge, no website line, no badge
  hex row, no Send Message button. Template: photo cover, hex avatar +
  level badge, name 24px, website caps, badge hexes +29, 3 stat columns,
  social squares, Add Friend + / Send Message.
- A13. Members filter bar: search only. Template: search + cyan search
  button + tabs (Recently Active / Newest Friends / Alphabetical) + grid/list
  toggles.
- A14. Profile: no social squares row (no data — omitted); no icon tab
  slider (About/Timeline/Friends/Groups/Photos/Videos/Badges); stats show
  Points instead of Visits, no country flag; other people's posts don't load
  ("Recent posts are not shown here yet.").
- A15. Type: `globals.css` has an UNLAYERED `h1–h6 { font-weight: 600 }`
  rule, which beats Tailwind's layered `font-bold` utilities — every heading
  renders at 600. Template headings are 700. (Verified in the built CSS.)
  Numbers aren't `tabular-nums`.
- A16. Banner on every page is 160px even on phones; template: 86px ≤680px,
  title 1.5rem, text hidden.

## B. Things that feel dated next to Instagram/Telegram

- B1. Emoji pill reaction row under every post — reads as a sticker bar.
  IG: quiet icon row (heart/comment/share); TG: picker on long-press.
- B2. 160px loud violet banner on top of every page — eats the first phone
  screen; IG/TG start content immediately.
- B3. No stories row at the top of the feed (IG's signature). DECISION ITEM —
  do NOT build without Martin's go-ahead; it is a feature, not craft.
- B4. Floating pill bottom nav (inset-x-3, rounded-2xl, shadow). IG/TG:
  flush full-width bar with hairline top border.
- B5. Dense chrome: header + 2 rails + 3 columns + footer; the feed column
  is ~49% and competes with widget columns.
- B6. Placeholder/promo widgets: "Forums" promo card in the right column;
  "Your thing is not listed?" CTA card on groups.
- B7. Mobile cards keep desktop padding (p-7 = 28px on a 390px screen).
- B8. Login: ALREADY modern (photo split, provider-first, email details,
  last-used badge, privacy/TOS) — no divergence. No change.

## Fix plan (unslop pass order)

1. Spacing: p-7 → p-5 sm:p-7 on cards/composer; header 80px desktop.
2. Color: shared `PageBanner` (gradient + hex pattern + flat SVG illustration
   per page); gradient profile ring; cyan rail active tile; cyan chat tile;
   Featured Badges replaces duplicate "Your rank"; Reactions Received
   (aggregated from loaded posts) replaces Forums promo card.
3. Icons: reaction picker + icon action row (heart/comment/share) in PostCard;
   add `IconShare`; keep emoji glyphs only inside the picker (reaction
   vocabulary, as in the template).
4. Copy: load posts for ANY profile (kills "Recent posts are not shown here
   yet."); keep honest copy elsewhere; remove promo/CTA filler cards.
5. Type: `globals.css` h1–h6 → 700; `tabular-nums` on stat numbers.
6. Layout: feed filter tabs (All / Friends / Groups / Mentions — all real
   client-side filters; Blog Posts omitted, no such post type); profile tab
   slider (About / Timeline / Friends / Badges); members sort tabs + list
   view; groups "Most Members" tab; flush mobile bottom nav; banner 120px
   on mobile.
7. Details: `FloatField` transition-all → named transitions; radii already
   12/10; focus rings already exist.
8. Visuals: banner illustrations as flat inline SVG; gradient covers for
   profiles/groups/members (HexPattern overlay); avatar ring already gradient.
9. Motion: already restrained (only loading skeletons pulse); no change
   beyond FloatField.

## Sensitive spots (do not regress)

- Dropdown/drawer hiding + toggle logic; login loop fix (sync auth init +
  /feed landing); `.txt` flight payloads (`docs/index.txt` must ship —
  do NOT re-add rsync excludes); `.nojekyll`; binary assets
  (`docs/landing-community.jpg`, `docs/favicon.ico`,
  `docs/_next/static/media/*`).
- Normal `npm run build` must keep passing. No tunnels. No Rust API / DB /
  `.env` / backup changes. No new features (no stories). "Vikinger" stays 0
  everywhere.

---

## 1:1 fidelity port — 2026-12-03 (Vikinger 1.3.0 theme + live demo)

Martin rejected the 01:35 pass ("a deprived-areas version of Vikinger").
This pass copies the theme's real values from `style.css` (540KB, 24,195
lines, v1.3.0), the PHP templates, and the live demo at
odindesignthemes.com/vikinger-theme/activity/. Ground-truth order: live
demo wins over the 1.3.0 zip where they conflict (the live demo is a newer
theme version). The earlier brief's "flat violet banner" claim was WRONG —
the real banner IS a violet→cyan gradient image with a hex pattern; the
previous pass's invented gradients were replaced by the theme's real
`banner-bg.png` + section icons.

### What was copied (exact template values)

**Tokens — `app/globals.css`:** body #F8F8FB, text #3E3F5E, text-alt
#8F91AC, text-alt-2 #ADAFCA, border #DEDEEA, divider #EAEAF5, card-alt
#FCFCFD, highlight #F7F7FB, hover #F2F2F9, error #F9515C, online #1DF377,
cyan-dark #00C7D9, YouTube #FD434F. Shadows (rgb(94,92,154)): card
`0 0 40px rgba(94,92,154,.06)`, over `3px 5px 20px rgba(94,92,154,.12)`,
over-dark `0 0 40px rgba(94,92,154,.12)`, over-big
`3px 5px 40px rgba(94,92,154,.1)`, buttons
`4px 7px 12px rgba(<colour>,.2)`, dark button
`3px 5px 10px rgba(62,63,94,.2)`. Rajdhani 500 body 0.875rem/1.714em;
headings 700/1em. Cards 12px, buttons 10px/48px (54px medium, 40px
small), inputs 54px/12px. Primary #23D2E2, hover #1BC5D4, light #41EFFF;
secondary #615DFA, hover #5753E4, dark #45437F; tertiary #FD4350.

**Header — `components/Header.tsx`:** static (NOT sticky), solid violet
#615DFA, 80px desktop / 60px ≤960px. Logo 80×80 (60 mobile) + "DIXLEN"
Titillium 900, 1.25rem, uppercase, white, ml-5, shown from lg up (live
demo shows the wordmark; 1.3.0 hides it ≤1500px). Grid trigger 80×80
(≥1366px only). Nav links px-6, h-20, 0.875rem 700, hover/active #41EFFF
(Feed/Groups/Members/Friends + "More ▾" dropdown: Forums, Marketplace,
Badges, Quests, Events, Streams, Blog). Search 30% ≥1366px, bg #4E4AC8,
placeholder "Enter your search here…", placeholder #8B88FF. Action cells
80×80 (60×60 ≤960px) with red count badges; settings gear dropdown. XP
bar DROPPED. Guest = teal "Login" pill + "Join free" link.

**Left rail — `components/SideRail.tsx`:** closed rail fixed 80px white,
NO avatar, NO badges, 11 icons (Feed, Groups, Members, Friends,
Messages, Notifications, Forums, Marketplace, Badges, Quests, Events),
48×48 rounded-xl, gap 2.5, menu margin-top 26px, active cyan tile +
cyan shadow, icons #ADAFCA, ≥1366px only. Expanded rail 300px: cover
76px, avatar overlapping -54px, name + @mention, badge hexes max 4 +
"+N", stats posts/friends/followers, "Sections" title, items px-30px
py-3. Mobile bottom nav kept (white, badges kept there).

**Layout — `components/Shell.tsx`:** right rail REMOVED (the theme has
none). Content max-w-1184 centred; fixed 80px rail sits in the left
margin (≥91px at 1366px). Sidebars NOT sticky. Large white footer: logo
+ description, 4 link columns (Community / Gamification / Forums / More
Links), "© 2026, Dixlen". No social icons (no brand glyphs in the zip).

**Banner — `components/PageBanner.tsx`:** real `banner-bg.png` (violet→
cyan gradient + hex pattern baked into the PNG) + real 184×172 section
icons (natural size desktop, 92×86 ≤960px). Desktop min-height 160px,
padding `52px 60px 0 200px`, title 2.25rem/700 white, text 1rem/500
white, margin-top 10px. Mobile ≤960px: flex, height 86px, padding
`0 28px 0 108px`, title 1.5rem, text hidden.

**Avatar — `components/Avatar.tsx`:** fallback is `default-avatar.jpg`
(gradient initials deleted). Rank badge is CIRCULAR (live demo, not the
1.3.0 hex): white outer ring + dark #45437F inner circle, sm/md 22px
text 10px, lg 28px text 12px, xl 40px text 16px. Online dot 12px, 3px
white border, left -2px top 3px.

**Feed — `components/FeedClient.tsx`, `PostCard.tsx`, `Composer.tsx`:**
Grid ≥1366px `280px / minmax(0,1fr) / 280px` gap-6; lg 32.43% /
minmax(0,1fr); banner→grid mt-8; widget padding px-7 py-8, content
mt-9. Filter = ONLY "All Updates" (simple-tab h-9, 0.875rem 700, active
border-b-4 #23D2E2) + "Show: Everything ▾" dropdown (Everything, Status,
Shares, Media, Photos, Videos, Friendships, New Groups, Forum Topics,
Forum Replies). Load More = plain centred text. Left widgets: Newest
Members (5, photo hex avatars + bold name + grey @handle + level badge)
+ Quests (5, real medal PNGs + name + desc + thin gradient progress
line). Right widgets: Popular Groups (5, violet letter hex + globe/lock
icon + small real member counts) + Badges (5, real PNG art ~48px + name
+ desc). Profile Completion / Stats Box / Reactions Received /
FeaturedBadges REMOVED (inventions, no real counterpart).
Post card px-5 py-6 (sm:px-7 sm:py-8), 12px radius, soft shadow. Header:
avatar md + level badge + line 1 (name 14px/700 + blue verified tick +
violet "Pro Member" pill + action sentence in regular grey, target link
cyan 600) + line 2 (timestamp 12px/500 #8F91AC). Action sentences:
uploaded a video / shared a GIF / shared a photo / created a poll /
started the topic {target} / replied to the topic {target} / created the
group {target} / joined the group {target} / shared {target} / became
friends with {target} / posted an update. Media full-bleed: video =
real YouTube iframe embed, photo = real plain `<img>`, GIF = dark
#3E3F5E tile with the 64×64 still centred + "GIF" badge. PollBox =
template `.poll-box` (nested white box px-7 py-8, question 1rem/700,
options as bordered 54px rows, 140px violet Vote button, results =
gradient #615DFA→#41EFFF bars on #E7E8EE track, max-w-472px). Footer
52px border-t: left overlapping 24px reaction circles (-6px overlap,
emoji 20px) + bold total, click opens 6-emoji picker; right "N
Comments" + "N Shares" text (comments UI kept, restyled to the theme's
logged-in look). Composer: 3 tabs Status/Blog Post/Poll (each 1/3,
65px in an 80px header, dividers 1×20px #EAEAF5, active border-b-4
#23D2E2); textarea bg #FCFCFD, no border, no radius, placeholder 500;
counter = remaining/total, right-aligned #ADAFCA; MAX_BODY 1000; footer
px-7 min-h-76px border-t, camera + hashtag left (22px gaps), Discard
(void, #ADAFCA, h-12 w-20) + Post (violet, h-12 w-20) right. NO avatar
in the composer. Blog Post tab = honest note + link to /blog; Poll tab
= "Polls aren't available yet" + back button.

**Icons — `components/icons.tsx` (75 exports):** all 55 real template
SVGs (fill `currentColor`, viewBox 0 0 20 20) + 20 hand-drawn kept
(Sun, Moon, Hashtag, Dots, Logout, Check, X, Plus, Image, Chat, Forum,
Music, Cooking, Wrench, Cart, Calendar, Pen, Edit, UserCheck, Monitor)
+ new `IconVerified` (blue circle #1ABCFF + white check). No Calendar,
Hashtag, Cart, Sun/Moon, Dots, Music, Cooking or Wrench SVGs exist in
the template — those stay hand-drawn.

**Demo data — `lib/demo-data.ts`, `lib/demo-art.ts`, `lib/api.ts`:**
10 users got the theme's cartoon avatars (marina 13.jpg, neko 03.jpg,
sarah 10.jpg, dex 08.jpg, nick 06.jpg, bearded 01.jpg, tim 04.jpg,
goo 11.jpg, alice 02.jpg, bob 12.jpg) + visits (marina 5700, neko
18900, sarah 12400, dex 9200, nick 3400, bearded 5100, tim 1200,
goo 2600, alice 180, bob 120). `demoAuthor()` adds points, verified
(marina, neko, sarah, dex), pro (marina only). Posts 10→20 with real
activity kinds (forum_reply, forum_topic, new_group, share, friendship,
joined_group, photo) and shares_count; p3 GIF → `/vk/forum/01.png`;
p19 bob photo → `/vk/login-background.jpg`. Group member counts = real
(DEMO_GROUP_MEMBERS: cosplayers 5, retro 4, indie 3, japan 3, street 3,
test-kitchen 3); posts per group real; group visits real. `fmtK(n)`:
5700→"5.7K", 930→"930". `badgeArt`/`questArt` map demo ids to the real
PNG art; `rankArt` maps the 5 ranks to shields 1–5; `creditArt` = blue
crystal. `ActivityKind` type + optional `points`/`verified`/`pro` on
authors, `shares_count`/`activity_*` on posts, `visits` on profiles and
groups.

**Profile — `app/u/[username]/ProfileClient.tsx`:** full width; cover
h-76px / 200px ≥481px / 300px ≥1366px with `default-cover.png`
fallback (gradient + HexPattern removed); info bar 126px desktop;
avatar overlap -mt-60px / -mt-20 / -mt-116px; buttons absolute top
-40px right 8, w-180px (114px ≤480px) on desktop, static centred below
avatar on smaller screens; "Follow" (NOT "Add Friend +") + "Send
Message"; name 24px bold centred, @username, website muted caps;
stats POSTS / FRIENDS / VISITS (or FOLLOWERS when visits is 0) / country
flag+name, values fmtK with dividers; bio/location/Joined moved to the
About tab; tab slider icon-only (80px tall, 122px items, px-43px,
dividers, active border-b-4 #23D2E2; Profile/Timeline/Friends/Badges);
Badges tab uses real PNG art; Rank progress bar gradient
#615DFA→#41EFFF.

**Groups — `app/groups/page.tsx`:** banner "Browse all the groups of
the community!"; Create group moved from banner to filter bar (violet
button); filter bar 96px (min-h-24) px-7, search h-12 + cyan square
button, tabs 162px wide h-24 with dividers (Newly Created / Most
Members / Alphabetical), grid/list toggles; grid
`repeat(auto-fit,384px)` gap-4 justify-center; card cover 96px
`default-cover.png`, avatar -mt-54px, name text-xl bold, tagline muted
caps (not cyan), stats MEMBERS/POSTS/VISITS (fmtK) with dividers
mt-30px, member hexes row (first 2 member avatars + "+N" violet hex,
fetched for the FIRST 12 groups only), Join button "Join Group!" +
IconJoinGroup, mt-10; description + "Started by" removed; list view
kept. Group detail cover = `default-cover.png` (was a pale violet band
with a letter).

**Members — `app/members/page.tsx`:** banner "Browse all the members of
the community!"; filter bar 96px px-7, search placeholder "Search
Friends", tabs 162px h-24 with dividers (Recently Active / Newest
Friends / Alphabetical — "Recently Active" sorts by post count, the
closest activity signal; the API has no last-active timestamp); grid
`repeat(auto-fit,384px)`; card cover 96px `default-cover.png`, avatar
-mt-54px, name text-xl bold, @username line REMOVED, website muted
caps, bio max-w-270px line-height 1.4286em, badge row = real PNG art
via `badgeArt` (locked ones greyed, mt-7), stats POSTS/FRIENDS/VISITS
(fmtK, dividers, mt-30px), Follow/Message h-12 flex-1, actions mt-10;
list view kept (stats Posts/Friends/Visits).

**Badges / Quests / Ranks / Credits pages:** real PNG art replaces the
coloured icon circles — badges 82×90 PNGs (locked ones greyed),
quest medals 46×46 (grey medal when not started), rank shields 92×90,
blue crystal on the credits balance card.

**Assets — `frontend/public/vk/`:** badges 24, quests 13, ranks 12
(shield-1..6 + tag-iron/bronze/silver/gold/platinum/legendary), credits
18 (crystal-*/stone-*/token-*), forum 8, avatars 15 (01–15.jpg; the
`00- People Illustrations.jpg` contact sheet deleted), plus the earlier
banner-bg.png, 11 section icons, logo.png, login-background.jpg,
default-cover.png, default-avatar.jpg. The 29 stale hashed chunks on
GitHub remain (unreferenced orphans; delete later, not now).

**Deleted:** `components/RightRail.tsx` (trash_id
20261202-224659-c0a1e7a1b10f4e0a87f954d9867f31eb, expiry 2027-01-01),
`components/HexPattern.tsx` (trash_id
20261202-225729-dca58ce3b5734efbbe9fe5b3f5d779c6, expiry 2027-01-01).
`FeaturedBadges` (in `components/badges.tsx`) deleted — dead code after
the feed rewrite. `gradientFor` deleted with the Avatar rewrite.

### What still differs (and why)

- **Circular rank badge vs 1.3.0 hex badge** — live demo wins (circular).
- **Header is static, not fixed** — live demo wins over 1.3.0's
  `position: fixed`; parent instruction.
- **Header nav is compact** (Feed/Groups/Members/Friends + "More"
  dropdown) vs the theme's Home/Careers/Faqs/Features — Dixlen has no
  Careers/Faqs pages; the nav lists what exists.
- **Header wordmark shown from lg up** (live demo) vs 1.3.0 hiding it
  ≤1500px.
- **No social squares** on profile/member cards — no social data in the
  API and no brand glyphs in the zip (theme icons are a font, not
  extractable SVGs).
- **No Dislike/Happy reactions** — backend has 6 keys
  (like/love/haha/wow/sad/angry); the live demo's DISLIKE/HAPPY counts
  are GamiPress reactions we don't have.
- **Dark mode kept** — the template has NO dark mode (its dark preset is
  a full token swap with green primary #40D04F, not a darkened light
  theme). Our dark tokens are unchanged from before.
- **Mobile bottom nav kept white** — the template has a guest-only
  `.floaty-bar` (60px violet, fixed bottom, login button) instead; the
  mobile drawer `navigation-widget-mobile` was not ported.
- **Login left as-is** — separate ordered redesign; the landing shell
  still uses an invented violet→cyan gradient backdrop. The template's
  `landing-background.jpg` is NOT in the zip; `login-background.jpg`
  (1084×1080) exists and will be used in that redesign.
- **Group avatars are violet letter hex tiles** — no group photos in the
  zip (group cards use the same tile in the feed's Popular Groups widget).
- **GIF is a 64×64 static still on a dark tile** — no real GIF asset
  ships in the template zip (Forum illustrations are 64×64).
- **Group member hex rows only for the first 12 groups** — a 50-group
  list would need 50 extra API calls.
- **Expanded rail third stat is followers, not comments** — no comment
  count in the API.
- **Avatar progress ring is a full gradient ring, not a true progress
  arc** — the template draws the arc on canvas; no per-avatar progress
  data exists.
- **"Newest Members" list is stable** — the template's rotates between
  reloads (random 5).
- **Marketplace / product / streams tiles still use `gradientForKey`**
  — no product photos in the zip; the template's category boxes layer
  gradients under category PNGs that are also absent.
- **Profile header has no verified tick** — no `verified` on ProfileView
  (only on feed authors).
- **Feed grid gap is 24px** (live demo) vs the 1.3.0 extraction's 16px.
- **"Recently Active" sorts by post count** — no last-active timestamp
  in the API.
- **Friends page banner subtitle is our own copy** ("People you follow
  — and people following you.") — the template has no friends-directory
  page; the friends list itself is the API's follow model.
- **Feed filter "Show" dropdown composes its label at runtime**
  (`Show: ` + option), so the contiguous string "Show: Everything"
  does not appear in the built chunks — "Show:" and "Everything" do.

### Verification (2026-12-03, after final edits)

- `npx tsc --noEmit` clean.
- Normal `npm run build`: 42/42 pages.
- Demo `npm run build:demo`: succeeded, exported to `docs/`.
- Served `docs/` on 127.0.0.1: `/` `/login/` `/feed/` `/marketplace/`
  `/u/marina/` `/groups/` `/members/` all 200; `index.txt` + `.nojekyll`
  ship.
- New strings confirmed in built chunks: "Newest Members", "Popular
  Groups", "Show:", "Browse all the members of the community!",
  "Browse all the groups of the community!", "Recently Active",
  "banner-bg.png", "/vk/avatars/01.jpg", "Pro Member", "joined the
  group".
- "vikinger" = 0 in `docs/` and 0 in `frontend/` (9 occurrences in
  source comments were reworded to "the 1.3.0 theme" / "the template").
- Login-loop fix NOT regressed: sync auth init untouched, demo sign-in
  still lands on /feed, `.txt` payloads ship, `.nojekyll` present,
  binary assets untouched.
- No backend changes. No new features (no stories row). No push run —
  manifest only (see below).

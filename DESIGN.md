# Dixlen design system and redesign record

Date: 2026-12-11. Scope: complete social-network redesign of the Next.js
frontend under Jakob's Law and Hick's Law, using the installed design
skills (UI/UX Pro Max, design, design-system, ui-styling, Appllama
pattern principles, antislop family in DURING mode, unslop, audit
detector, cognitive-ux-community, ux-laws, ui-ux-20-laws,
ux-laws-audit). The UI/UX Pro Max rose/blue/Playfair direction was
rejected as off-brand; Dixlen keeps violet and Inter.

## Design read

A general social community for everyday people, calm, familiar, lively.
Dial: ENERGY 2 / RHYTHM 2 / MOTION 1. People follow people and groups,
post media and text, discover communities, and message each other.
World: a neighborhood community board brought online. People and their
media carry the color; chrome stays quiet. Signature: one violet accent
and a small level/status marker. Gamification is identity detail, never
the main interface.

## Tokens and primitives

Defined in `frontend/app/globals.css`.

- One neutral family, one accent: violet `#615dfa` (white text on it is
  4.71:1). Cyan tokens remain only so legacy class names resolve;
  `vk-cyan-light` now resolves to a light violet for dark-mode accent
  text. No gradient, glass, or glow chrome. Flat surfaces, hairline
  dividers, 14px surface radius, 10px control radius, pills for primary
  actions/chips/avatars.
- Text: `#17171c` primary, `#4f525e` secondary (7.77:1 on white),
  `#686c78` muted (5.24:1 on white, 5.02:1 on canvas). Dark: `#f2f2f4`,
  `#b8b8c2` (9.33:1 on card), `#9696a2` (6.68:1 on canvas). Verified
  with the antislop-human contrast checker.
- Type: Inter only. 15px social body, 13-14px secondary, 22px page
  titles. No uppercase tracked micro-labels (zero `uppercase` classes
  remain in app/components). No em dashes in UI copy.
- Shared primitives: `.dx-btn` (+ primary/secondary/outline/danger),
  `.dx-icon-btn`, `.dx-input`, `.dx-label`, `.dx-tabs`/`.dx-tab`,
  `.dx-chip`, `.dx-card`, `.dx-menu`/`.dx-menu-item`. Minimum 44px touch
  height on primary controls and icon buttons. Visible focus ring,
  reduced-motion support, safe-area padding on mobile nav and sheets.

## Navigation model (Jakob + Hick)

- Top bar on every app page: logo (home), persistent search,
  notifications, avatar menu (profile, settings, theme, sign out).
- Five primary destinations maximum, same everywhere: Home, Discover,
  Create, Messages, Profile. Desktop left rail (labels at xl, icons at
  lg), mobile bottom bar with raised Create. Active state is filled
  icon plus weight/background, never color alone.
- Everything else lives in one grouped More menu: People (Groups,
  Friends, Members), Community (Forums, Events, Marketplace in demo),
  You (Notifications, Badges, Quests, Settings). Routes unchanged.
- Page header is a quiet title row (`PageBanner` API kept, template
  gradient banner and section artwork removed from all 13 callers).
- Social reading column 640px (feed, post detail); blog/legal 680px;
  app container max 1120px; right rail only on xl feed, max 2 modules.

## Choice limits (Hick)

- Feed tabs: 3 (Home/Following/Favorites). Filter and feed explanation
  folded into menus. No quest/badge/streak widgets in the reading path.
- Composer: text and photo first; poll/video/story/live/event behind
  More; audience is one chip with a menu; one dominant Post button.
- Post actions: 4 visible (Like, Comment, Share, Save). Everything
  else in the more menu, safety separated at the bottom.
- Profile: 1 primary, 1 secondary, rest in More; 4 tabs
  (Posts/Media/Groups/About); Badges/Saved/Close Friends in About.
- Group: 3 tabs (Discussion/Members/About); channels, rules, roles,
  moderation secondary. Groups list: search plus 2 selects.
- Discover/Search tabs: 3. Messages filters: 3 visible, rest in menu.
  Notifications tabs: 2. Marketplace: search, category select, cart.
- Settings: 5 grouped sections, danger (sign out) separated last.
- Every empty state offers exactly one next step. Menus are grouped,
  short, destructive actions separated and red.

## Community model (cognitive-ux-community)

Labels: Standard / requirement, Evidence-informed default, Hypothesis
to test.

- Newcomer-to-contributor path (Evidence-informed default): sign in or
  create account, land on feed, observe stories/posts/groups without
  posting, Discover suggests people/groups with one-line reasons,
  first low-risk actions are follow/join/react, composer states who
  will see a post before posting. Group pages show rules and visibility
  before joining; joining never happens silently from a tile.
- Audience/visibility model (Standard / requirement): composer audience
  chip defaults to Everyone and states the audience in plain words
  above Post; group composer states group, channel, and that only
  members see it; profile Saved is own-only; DM streaks visible only
  to the two people; message requests are a visible safety row with
  accept/decline; who-can-message settings remain available.
- Safety flow (Standard / requirement for findability; backend is a
  limitation): Report, Mute, Block are findable in every post menu,
  profile More menu, group About/header menu, and thread menu,
  separated from ordinary actions. There is no report/mute/block/
  moderation/appeal endpoint in the API or demo layer, so each flow
  explains the effect and then honestly states it is not connected yet
  and nothing was sent or changed. No fake success states. Settings
  Privacy and safety states the same plainly and points to
  Privacy/Terms and the contact path. Appeal cannot exist until
  moderation actions exist; this is a backend gap, not a UI claim.
- Notification controls (Evidence-informed default): All/Unread tabs,
  mark all read, settings gear deep-links to
  `/settings#notifications`; three device-local switches (followers,
  messages, reactions/comments) with instant feedback, honestly
  labelled device-only. No backend preference or push claim.
- Anti-pressure (Hypothesis to test): streaks opt-in/pausable with a
  freeze and no public loss state; quests opt-in, rewards are badges,
  never cash/random; credits state points are not money and cannot be
  bought or spent; no XP in the feed; calm empty states. Test metric:
  newcomer first-week return and first contribution rate, with report
  resolution time as the safety guardrail once reporting is real.

## Route coverage

All routes brought into the same shell, hierarchy, spacing, type, and
states: login, register, privacy, terms, home/feed, discover, search,
post detail, profile, groups list/detail/new, messages list/thread,
notifications, settings, members, friends, forums list/thread,
marketplace list/product/cart/checkout, blog list/post, badges,
quests, credits, ranks, events, streams, 404 (new `app/not-found.tsx`).
Loading states are content-shaped skeletons on feed, search,
notifications, post detail. Drafts persist for composer (per
group/feed) and message threads (per thread) in sessionStorage.

## Law-by-law audit (ux-laws-audit)

- Fitts: pass with notes. Primary/icon targets 44px, post menu 44px
  (was 22px), whole rows clickable, destructive actions separated.
  Some inline text links remain small by design (secondary actions).
- Hick: pass. Choice limits above; remaining long lists are grouped
  (More menu, settings sections, notification time groups).
- Steering: N/A mostly; no drag paths. Horizontal tab/story rows use
  native scroll with truncated labels.
- Miller: pass. Chunks of 3-5: nav 5, More groups 3-4, settings 5,
  tabs 2-4, post actions 4.
- Tesler: pass with notes. Smart defaults (Everyone audience,
  members-only group default, first-collection save), forgiving search,
  plain errors, drafts preserved. Complexity that remains is honest:
  demo-only safety/checkout/OAuth are labelled, not hidden.
- Jakob: pass. Logo home, search top center, bell/avatar top right,
  bottom nav mobile, left rail desktop, profile order, avatar-led
  rows, standard labels (Log in, Sign up, Settings, Save, Cancel),
  native selects/details, Enter submits, Escape closes menus/viewer.
- Gestalt: pass. Proximity (label/input, author/meta), similarity
  (one row grammar, one button language), common region (hairline
  cards only where content is a card), continuity (aligned columns).
- Serial position: pass. Home first, Profile last in nav; Create
  center on mobile; safety last in menus; sign out last in settings.
- Banner blindness: pass. Template gradient banners removed; primary
  actions sit in content flow, not banner slabs.
- Weber: pass with notes. One accent makes the primary action the
  noticeable difference; unread uses weight + dot + badge, not tint
  alone. Gamification markers are deliberately low-contrast detail.
- Doherty: partial. Optimistic like/follow/join/unfollow with
  rollback, skeletons, instant toggle feedback. Real API latency and
  bundle weight were not measured in this pass.
- Von Restorff / Occam: pass. Single accent; duplicate surfaces cut
  (events calendar, members grid toggle, friends dual grids, feed
  left widgets, duplicate auth toggle).

Critical/medium findings from the audit were fixed in this pass
(template banners, 7-format composer, 5-tab profile, 3-column group,
folder-chip overload, missing safety paths, 22px targets, low-contrast
muted text). Remaining lows: lint debt below, no rendered screenshot
verification, backend safety/OAuth/payment gaps.

## Verification evidence (2026-12-11)

- `npx tsc --noEmit`: pass.
- `npm run build` (normal): pass, all routes listed.
- `npm run build:demo`: pass in a disposable copy of the frontend
  (the real `docs/` was not touched; the script rsyncs into docs, so
  it was run in the copy). Static export produced all routes.
- HTTP check of the demo export: 27 routes returned 200 (/, login,
  register, privacy, terms, feed, discover, search, groups,
  groups/new, messages, notifications, settings, members, friends,
  forums, marketplace, marketplace/cart, marketplace/checkout, blog,
  badges, quests, credits, ranks, events, streams, u/marina).
- Contrast: token pairs above, checker-verified AA.
- Grep checks: zero `uppercase` classes in app/components; gradient
  only in the renamed solid-color helper name and comments; cyan only
  as the dark-mode light-violet token name.
- `npm run lint`: 66 problems (31 errors, 35 warnings), dominated by
  pre-existing `react-hooks/set-state-in-effect` and `<img>` patterns
  that also exist in untouched lib files. Not introduced wholesale by
  this redesign, but not cleaned up either. Treat as known debt.
- Live verification after the redesign pushes (GitHub Actions runs
  12-15; commits cc566f0, 3e1ba7e, bc096b5, 468efe3) confirmed entry,
  feed, routes, dark mode, focus, safety-menu findability, desktop
  left rail/grouped More/right rail, and phone-width Feed, Search,
  Marketplace, Quests and Ranks. Defects found across those checks
  were fixed in batched follow-ups: messages/top-bar overflow,
  clipped Favorites tab and Save/Comment actions, bottom-nav
  clipping/layering, old gradient default covers, duplicate Discover
  and Search fields, low-contrast watching label, squeezed quest/rank
  rows, missing Blog/Streams/Credits/Ranks in More, a clipped account
  menu, and safety/legal copy that did not state the demo limitation
  before confirmation. Console capture remains unverified because the
  checking browser exposed no console.

## Limitations

- No backend report/mute/block/moderation/appeal, OAuth, payments, or
  notification preferences exist; UI paths are coherent and honestly
  labelled. Do not market them as working.
- Login gate kept (guests go to /login), so public Discover remains
  undecided; newcomer observation happens after sign-in/demo entry.
- Demo data and artwork unchanged; some photo tiles still reuse avatar
  art. Voice rooms, live/event drafts, and other demo limits unchanged.
- Feed inline composer and Create sheet share a sessionStorage draft;
  an already-mounted composer reconciles on reload, not live.

## Reels and mobile navigation (2026-12-11, Martin's screenshots)

- Mobile bottom nav is Instagram-ordered: Home, Search, Reels centre
  (square-play icon, no Add), Messages paper plane, Profile avatar.
  Selected item sits in a pill. On /reels the bar is black with white
  icons; elsewhere it follows the app theme. Create stays reachable
  from the Reels top-left + (same composer sheet) and the desktop rail.
- /reels is immersive: no top bar, full-viewport snap-scrolling
  vertical reels on mobile, centred 9:16 stage with the desktop rail
  on large screens. Right action rail (like, comment, repost, share,
  save, more), author/Follow/caption bottom-left, progress bar,
  comments sheet with shrunken reel card, more sheet (Playback, Why
  you're seeing this, Interested, Not interested, Report), and share
  sheet (people grid, story/WhatsApp/share/copy-link row).
- Demo honesty: no local video assets exist yet, so reels are
  animated media surfaces over existing artwork with simulated
  progress and no audio. Copy link and WhatsApp share are real;
  story/status/GIF/report say not connected instead of faking success.

## Icon family (2026-12-11, icon-design skill)

- One contract for the whole pack, recorded at the top of
  `frontend/components/icons.tsx`: 24x24 canvas, live area roughly
  3..21, general stroke 1.8 with round caps/joins beside Inter text,
  Instagram variant stroke 2.0 for nav/Reels/Explore at 24-32px,
  corner radii 2-4.5, filled means active/selected only.
- The old 20x20 filled template glyphs (some with hard-coded fills
  that broke dark mode) were redrawn as clean stroke icons with the
  same concepts; hand-drawn and Instagram/Reels glyphs were
  normalized to the same bounds and terminals. Every exported name
  and props API is preserved; `IconFlame` was added so streaks use
  the shared family instead of a local copy.
- currentColor everywhere. Exceptions: verified tick brand blue,
  and filled Reels uses a transparent even-odd play cutout so it
  reads on the dark Reels bar and on a light selected pill.
- Inline UI SVGs outside icons.tsx (chevrons, play, flame) now route
  through the family; the only inline SVG left is the Apple brand
  mark in AuthForms.

## Mobile headers + own profile (2026-12-12)

- Mobile (<lg) no longer has the global logo + search + bell +
  avatar bar. `MobileHeader` is route-aware, Instagram-style:
  home (+ / Dixlen wordmark / heart to notifications), messages
  (centred username + chevron account menu / compose), search and
  discover (search pill / bookmark to saved), profile (+ /
  username + chevron / hamburger account menu), everything else a
  quiet back + title. Threads and Reels keep their own chrome with
  no double header. Desktop keeps TopBar + left rail.
- PageBanner titles hide on mobile (the header carries the title);
  a banner action still renders.
- Own profile lives at the fixed `/profile` route. Bottom nav,
  rail, account menus and settings link there. `/u/[username]`
  remains for other people and is only prerendered for demo
  usernames, which is why a real account's profile used to 404 in
  the static export. Real-mode profile shows honest zero stats;
  edit profile is labelled not connected (no backend endpoint).

## Style references (2026-12-12, Martin's mapping)

Each surface borrows the grammar of the app that does it best,
translated into Dixlen's one-accent system. References are for
layout and interaction patterns only; no brand colours, logos or
assets are copied.

- Feed: X / Threads hairline feed. One column of posts separated
  by hairlines, quiet chrome, a single accent (violet #615DFA)
  for the active state and primary action. No card soup.
- Streams / video browsing: YouTube sidebar + filter chips.
  Persistent left navigation, horizontal chip row for categories,
  thumbnail-first grid.
- Groups: Discord dark surfaces. Deep neutral panels, channel
  list on the left, member list on the right. Violet #615DFA
  stays the accent; Discord blurple is never copied.
- Chat: WhatsApp warmth. Soft wallpaper field, rounded bubbles,
  familiar ticks and timestamps, calm over clever.
- Live: Twitch LIVE badge + viewer chip. Solid red LIVE pill
  (`.dx-live-badge`) and an eye + viewer count on the tile.
- AI threads: ChatGPT achromatic. Black/white/grey only, no
  accent colour inside AI conversations, so AI never reads as a
  person.

## Create sheet, real publishing, Settings (2026-12-12)

- Every + (mobile home/profile header, Reels, desktop rail) opens
  one Instagram Create bottom sheet: handle, "Create" title, icon
  rows Reel / Post / Story / Highlights / Live. Reel, Post and
  Story publish for real in real mode (device or camera media,
  preview, caption, upload progress, success with profile/Explore
  links). Highlights and Live are labelled not connected yet;
  tapping shows that note. Demo mode keeps Marina's demo composer
  on the Post row and states that real publishing needs a real
  account, with the sign-in path in the sheet.
- Explore leads with real published posts; demo tiles follow with
  a Demo badge. Real tiles open a detail sheet (author, caption,
  delete-own); video tiles preview muted on hover.
- Own profile is real in real mode: avatar, bio, post count and
  Posts/Reels grids from the backend; Edit profile uploads the
  avatar and saves name/bio for real. Share profile unchanged.
- Profile hamburger menu is cleaned to items that go somewhere:
  Settings, Saved, Archive, Log out. No My profile, no theme
  toggle, no Notifications (theme lives in Settings, the home
  heart owns notifications).
- Settings is "Settings and activity": search that filters rows,
  grouped icon rows with chevrons and value labels (Your account,
  How you use Dixlen, Who can see your content, Blocked and
  muted, Help and about, Log out). Theme and notification choices
  are device-local and really applied; privacy, Close Friends,
  blocking and language say not connected instead of faking
  controls, because the backend has no such fields yet.

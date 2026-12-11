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

## Verification evidence (2026-12-11, local only, no push)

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
- Live phone-width verification after the first redesign push
  (GitHub Actions run 12, commit cc566f0) confirmed entry, feed,
  routes, dark mode, focus, Escape, and safety-menu findability. It
  also found mobile defects that were then fixed in one batched
  follow-up: messages/top-bar overflow, clipped Favorites tab and
  Save action, bottom-nav clipping, old gradient default covers,
  duplicate Discover search, low-contrast watching label, squeezed
  quest/rank rows, and safety/legal copy that did not state the demo
  limitation before confirmation. Desktop and console capture still
  require a separate live check because that browser was fixed at
  phone width and exposed no console.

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

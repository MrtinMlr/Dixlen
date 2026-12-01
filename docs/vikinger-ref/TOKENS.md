# Vikinger 1.3.0 — Design Token Sheet (for Dixlen rebuild)

Source: Vikinger 1.3.0 theme zip (tokens only, no code/assets copied) +
live demo https://odindesignthemes.com/vikinger/ (static HTML demo;
screenshots are of a local mirror — direct Chrome access to the live
site is blocked by the VM egress proxy, CSS is byte-identical).
Verified 2026-11-30. Screenshots in this same folder.

## Colors (default/light preset — `vikinger-customizer-utils.php`)
| Token | Hex | Used for |
|---|---|---|
| `--color-secondary` | `#615DFA` | Header bg, violet buttons, focus borders |
| `--color-secondary-hover` | `#5753E4` | Violet button hover |
| `--color-secondary-dark` | `#45437F` | Level-badge hex, dark accents |
| `--color-primary` | `#23D2E2` | CYAN accent: primary buttons, active tabs/tiles, links-hover |
| `--color-primary-hover` | `#1BC5D4` | Cyan button hover |
| `--color-primary-light` | `#41EFFF` | XP/progress gradient end, light cyan |
| `--color-primary-dark` | `#00C7D9` | Logo block bg, link color, dark cyan |
| `--color-tertiary` | `#FD4350` | Red buttons, YouTube, dislike |
| `--color-tertiary-hover` | `#DD343F` | |
| `--color-body` | `#F8F8FB` | Page background |
| `--color-box-background` | `#FFFFFF` | Cards |
| `--color-box-background-alt` | `#FCFCFD` | Alt card bg, composer textarea |
| `--color-box-highlight-background` | `#F7F7FB` | Highlighted rows (unread) |
| `--color-box-hover-background` | `#F2F2F9` | Hover rows |
| `--color-text` | `#3E3F5E` | Primary text; also default `.button` bg |
| `--color-text-alt` | `#8F91AC` | Secondary text |
| `--color-text-alt-2` | `#ADAFCA` | Tertiary text, default icon fill |
| `--color-icon-highlighted` | `#3E3F5E` | Active icon fill |
| `--color-border` | `#DEDEEA` | Input borders |
| `--color-divider` | `#EAEAF5` | Dividers |
| `--color-avatar-rank-hexagon` | `#45437F` | Level badge inner hex |
| Header input bg | `#4E4AC8` | Search field (**NOT #5B58D5 — that hex appears nowhere**) |
| Header placeholder/icon | `#8B88FF` | Search placeholder, idle header icons |
| Header divider | `#7A77FD` | Dividers between header sections |
| Header XP track | `#4A46C8` | XP bar underline in header |
| Header XP fill | `#41EFFF` | Solid cyan (start=end) in header |
| Content progress gradient | `#615DFA → #41EFFF` | Rings + linear bars in content |
| Content progress track | `#E7E8EE` | |
| Error red | `#F9515C` | Form errors, offline dot |
| Online green | `#1DF377` | Online dot |
| Social | FB `#3763D2`, Twitter `#1ABCFF`, IG `#F8468D`, Twitch `#7B5DFA`, YT `#FD4350`, Patreon `#FF7A51`, Discord `#7289DA` | |
| Selection | bg `#23D2E2`, text `#FFF` | |

## Shadows (shadow color `#5E5C9A` = rgb(94,92,154))
- Card/box: `0 0 40px 0 rgba(94,92,154,.06)`
- Over-box (dropdowns, stickers, controls): `3px 5px 20px 0 rgba(94,92,154,.12)`
- Over-box dark (form-box, big dropdowns): `0 0 40px 0 rgba(94,92,154,.12)`
- Over-box big: `3px 5px 40px 0 rgba(94,92,154,.1)`
- Colored button: `4px 7px 12px 0 rgba(<button-color>,.2)` (cyan `rgba(35,210,226,.2)`, violet `rgba(97,93,250,.2)`)
- Default dark button: `3px 5px 10px 0 rgba(62,63,94,.2)`

## Typography
- Primary: **Rajdhani** 400/500/600/700 — everything (headings 700, body 500, buttons 700, inputs 700)
- Secondary: **Titillium Web** 400/900 — logo/brand + landing title only (900), loader title
- Base: 16px. Body copy: Rajdhani 500, `0.875rem` (14px), line-height `1.714em`
- Section title: `1.625rem` (26px) 700; section pretitle: `0.75rem` 600 UPPERCASE, `#8F91AC`
- Banner title: `2.25rem` (36px) 700 white; banner text `1rem` 500 white
- Widget-box title: `1rem` 700; widget text `0.875rem` 500
- Meta text (counts, timestamps): `0.75rem` 700
- User name (card): `1.5rem` 700 (short-description title); card name `1.125rem`
- Form-box title: `1.625rem`; landing title: Titillium 900, `6.5rem` (104px) UPPERCASE
- Inputs: `1rem` 700; placeholder `0.875rem` 500 `#ADAFCA`
- h1–h6, a, p: Rajdhani, line-height `1em` (headings); all headings weight 700

## Radii / sizes
- Card radius: **12px** (cards, widget-box, sidebar-box, banners, form-box, inputs, tab-box, profile-header)
- Button radius: **10px**; heights: default **48px**, `.medium` 54px, `.small` 40px (font `0.75rem`)
- Inputs: height **54px**, padding `0 18px`, radius 12px, border `1px #DEDEEA`, focus border `#615DFA`
- Pills (tag-sticker, pinned tag): radius **200px**
- Small UI radius: 8px (date sticker), 6px, 4px (checkbox)
- Icon size: **20×20** standard (outline style); small-arrow 6×8; more-dots 22×6
- Grid gap: **16px**; widget padding: **32px 28px**; section-header margin-bottom 32px
- Content: max-width **1184px** (measured 1142px incl. gutters at 1440w), top padding **112px** (= 80 header + 32), bottom 100px

## Header (fixed, `z-index: 10000`)
- Height **80px** desktop / **60px** ≤960px; bg `#615DFA`; logo block 80×80 (60 mobile) in `#00C7D9`
- Left→right: logo → grid trigger → nav links (Home/Careers/Faqs/…) → search (30% width) → XP `NEXT: 38 EXP` (110px) → points → action icons (80×80 cells, icons `#8B88FF` → `#FFF` hover) → gear
- Search: `.interactive-input.dark`, bg `#4E4AC8`, no border, radius 12px, placeholder `#8B88FF`, magnifier icon right

## Left rail (`.sidebar.navigation-widget`)
- Expanded 300px (slides over content); **closed 80px** — the demo default, white, full-height below header
- Top: own hex avatar; menu icons 20px outline `#ADAFCA`; active item = **cyan rounded tile** (`.menu-item.active > .menu-item-link`: bg `#23D2E2` + cyan shadow, white icon/text)
- Right rail: friends/chat avatar stack, ~80px white, hex avatars + level badges + online dots, cyan chat tile at bottom

## Hexagon avatars (canvas-drawn, pointy-top, h/w = 1.1, rounded corners)
- Sizes (outer × image × progress-ring × badge): default **100×110** / 68×74 / 84×92 / 28×32; medium 120×132 / 100×110; big **148×164** / 124×136; small 50×56 / 40×44; micro 22×24 / 18×20
- White border ring (box-bg color); progress ring 8px stroke, gradient `#615DFA→#41EFFF`, track `#E7E8EE`
- Level badge: outer hex 28×32, inner dark hex 22×24 `#45437F`, white number `0.75rem` 700, bottom-right
- Online dot: 12px circle, 3px white border, top-left; online `#1DF377` / offline `#F9515C` / away `#ADAFCA`

## Feed (`grid-3-6-3`: 23.99% / 49.32% / 23.99%, gap 16px; measured 274 / 563 / 274 px at 1440)
- Left: Profile Completion card (59% arc ring, 11/30 Quests, 22/46 Badges, Featured Badges), Open Quests, Members widget
- Center: composer (tabs Status/Blog Post/Poll, active = cyan 4px underline; textarea `Hi Marina!…`, counter 998/1000; photo/settings/hashtag icons; Discard + violet Post btn; footer min-height 92px) → filter tabs (All Updates/Mentions/Friends/Groups/Blog Posts, active cyan underline) → posts (hex avatar + level badge, `…` menu, 8 reactions: Like/Love/Dislike/Happy/Funny/Wow/Angry/Sad, React!/Comment/Share)
- Right: Stats Box (violet, 220px, 87.365 Profile Views +3.2%, line graph) → Reactions Received (Like 12.642 / Loves 8.913 / Dislikes 945 / Happy 7.034) → Calendar widget → Friends Activity → Groups
- Banner above grid: `section-banner`, min-height 160px, bg image `banner-bg.png` (violet→cyan hex pattern) + per-page icon illustration; title 2.25rem, text 1rem

## Profile
- Cover 300px (200px small screens), top radius 12px; info bar 126px; big hex avatar (148×164) centered overlapping cover
- Stats row: 930 POSTS / 82 FRIENDS / 5.7K VISITS / country flag / name / website; social squares right
- Buttons: **Add Friend +** violet (secondary), **Send Message** cyan (primary)
- Icon tab slider below (About, Timeline, Friends, Groups, Photos, Videos, Badges, …), active = cyan underline; then 3-col: About Me / timeline posts / Stream Box

## Groups / Members (`.grid.grid-4-4-4`: `repeat(auto-fit, 384px)`, gap 16px)
- Banner (160px) + filter bar (white 12px card, 96px): search input + cyan square search btn, tabs (Groups: Newly Created/Most Members/Alphabetical; Members: Recently Active/Newest Friends/Alphabetical), grid/list view toggles
- Member card 384px: cover, big hex avatar overlapping center + level badge, name, website (muted caps), badge hex row (+29), stats (posts/friends/visits), social squares, bio, **Add Friend +** violet + **Send Message** cyan
- Group card 384px: cover, hex avatar, public globe / private lock badge (white rounded square, top-right of avatar), name, tagline caps, stats (members/posts/visits), member hexes +N, full-width violet **Join Group!** button (with group icon)
- Counts: Members (256), Groups (7); "Showing 9 out of 256 members"

## Landing / Login-Register
- Full-screen illustrated bg (`landing-background.jpg`, violet→cyan space scene); white dotted circle decoration right
- Left: logo, `WELCOME TO` 1.5rem/500, `VIKINGER` Titillium 900 6.5rem white, text 384px 1.125rem/500, Login/Register tab-switch (white active tab / outlined inactive), 90px below text
- Right: form-box 484px, padding 64px, radius 12px, shadow over-box-dark, rocket illustration overflowing top; tabs 70px; title 1.625rem centered; floating-label inputs (label sits on the border); Remember Me (cyan checkbox) + Forgot Password?; violet submit `Login to your Account!`; divider `Login with your Social Account`; social squares FB/Twitter/Twitch/YT
- Register form: Email / Username / Password / Repeat Password / news checkbox / activation-email note

## Breakpoints
- ≤1366px: feed grid → 2 cols (32.4% / 66.2%); search 50%
- ≤1024/960px: header 60px; grids collapse; profile cover 200px
- ≤680px: directory grids → 1 col; banner → 86px, title 1.5rem, text hidden
- ≤480/500px: form-box padding 40px 32px; landing stacks

## Corrections to the claimed tokens
- ❌ Search field `#5B58D5` — **0 occurrences** in demo CSS and zip. Correct: `#4E4AC8`.
- ⚠️ "Gradient banner" — banners are an **image** (`banner-bg.png`, violet→cyan hex pattern), not a CSS gradient. Rebuild with a matching gradient + hex pattern or a recreated image.
- ⚠️ "3-column cards" for groups/members — actually `repeat(auto-fit, 384px)` (2–3 per row depending on width).
- ⚠️ "Condensed bold headings + regular body" — one family, **Rajdhani**, for almost everything (700 headings / 500 body 14px); Titillium Web 900 only for logo/landing title.
- ⚠️ "Friends rail right" — right rail is an **avatar/chat rail** (~80px); the right content column (stats/calendar) is part of the 3-col feed grid.
- ✅ Confirmed: header `#615DFA` 80px; cyan `#23D2E2`; bg `#F8F8FB`; cards 12px + soft shadow; colored button shadows; hex avatars + dark level badge; 80px icon rail, active = cyan tile; 3-col feed with profile-completion left / composer+posts center / stats+calendar right; Join Group! violet / Add Friend + violet / Send Message cyan.

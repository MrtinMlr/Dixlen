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

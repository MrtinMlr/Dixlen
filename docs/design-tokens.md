# Dixlen design tokens

Reference for the CSS custom properties and shared utilities in
`frontend/app/globals.css`. Two layers exist:

1. **Palette layer** (`--color-vk-*`, `--shadow-vk-*`, `--radius-vk-*`)
   declared in Tailwind's `@theme` block. These generate the `vk-*`
   utility classes (`bg-vk-violet`, `text-vk-text-alt`, …) used across
   the app. The `vk-` prefix is historical; it is just a name.
2. **Semantic layer** (`--dx-*`) declared on `:root` / `.dark`. New
   hand-written CSS should read these instead of hard-coding hex:
   they alias the palette and flip with the theme automatically.

One accent only: violet `#615dfa`. Cyan tokens remain so legacy class
names resolve; do not use cyan as a second accent. Inter everywhere.

## Colour (semantic)

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--dx-bg` | `#fafafa` | `#0c0c0f` | page background |
| `--dx-surface` | `#ffffff` | `#141419` | cards, menus |
| `--dx-surface-alt` | `#f5f5f7` | `#1f1f26` | inset / media placeholder |
| `--dx-surface-hover` | `#e9e9ee` | `#26262e` | hover fill |
| `--dx-text` | `#17171c` | `#f2f2f4` | primary text |
| `--dx-text-muted` | `#4f525e` | `#b8b8c2` | secondary text |
| `--dx-text-faint` | `#646874` | `#9696a2` | captions (AA on its surface) |
| `--dx-border` / `--dx-divider` | `#e2e2e8` / `#ececf0` | `#282830` | hairlines |
| `--dx-accent` | `#615dfa` | same | fills, rings, active states |
| `--dx-accent-ink` | `#453fd6` | `#a5a1ff` | violet **text** (brand violet alone is below AA as text) |
| `--dx-accent-soft` | `#eeeeff` | violet at 20% | selected chips, avatar disc |
| `--dx-danger` | `#c81e2b` | `#ff8a94` | destructive text/icons |
| `--dx-danger-soft` | `#fdf0f1` | red at 12% | destructive hover fill |
| `--dx-success` | `#1a9e4b` | same | online / success dot |
| `--dx-focus` | `#615dfa` | `#a5a1ff` | focus-visible ring |

## Type scale

Body is 15px; secondary 13px; page titles 20–24px.

| Token | Size | Utility |
| --- | --- | --- |
| `--dx-text-xs` | 12px | `.dx-type-caption` |
| `--dx-text-sm` | 13px | `.dx-type-secondary` |
| `--dx-text-base` | 15px | `.dx-type-body` |
| `--dx-text-md` | 16px | — (emphasised body, inputs) |
| `--dx-text-lg` | 18px | — (card titles) |
| `--dx-text-xl` | 20px | `.dx-type-title` |
| `--dx-text-2xl` | 24px | — (large page titles) |
| `--dx-text-display` | `clamp(28px, 5vw, 40px)` | `.dx-type-display` |

Line heights: `--dx-leading-tight` 1.2, `--dx-leading-snug` 1.35,
`--dx-leading-body` 1.5. Weights: `--dx-weight-regular` 400 through
`--dx-weight-bold` 700.

## Spacing, radius, stacking, motion

- Spacing is a 4px scale: `--dx-space-1` (4px) … `--dx-space-12` (48px).
- Radius: `--dx-radius-control` 10px, `--dx-radius-card` 14px,
  `--dx-radius-sheet` 20px, `--dx-radius-pill` 999px (avatars, chips,
  primary pill actions only).
- Stacking: `--dx-z-chrome` 40 < `--dx-z-menu` 50 < `--dx-z-sheet` 60
  < `--dx-z-banner` 70 < `--dx-z-toast` 80 < `--dx-z-skip` 100.
- Motion: `--dx-duration-fast` 120ms, `-base` 180ms, `-slow` 320ms;
  easings `--dx-ease`, `--dx-spring`, `--dx-spring-soft`,
  `--dx-ease-out`. Transform/opacity only.
- `--dx-touch: 2.75rem` is the minimum touch target (44px).

## Buttons

Base `.dx-btn` plus one variant: `.dx-btn-primary`,
`.dx-btn-secondary`, `.dx-btn-outline`, `.dx-btn-danger` (quiet/ghost
destructive), `.dx-btn-destructive` (solid red, for the confirming
action in a destructive dialog), `.dx-icon-btn` for icon-only.

States:

- **Loading** — add `.dx-btn-loading` (or `aria-busy="true"`) and set
  `disabled`. A `currentColor` spinner (`.dx-spinner` standalone)
  precedes the label in layout flow, so the button does not change
  width. Keep the label text for screen readers.
- **Disabled** — `:disabled` and `[aria-disabled="true"]` render
  identically (45% opacity, `not-allowed`, no press transform).
  `aria-disabled` stays focusable, so its handler must no-op.
- **Focus** — keyboard focus gets a 2px `--dx-focus` outline plus a
  soft halo (`:focus-visible`); pointer focus shows nothing. Text
  fields carry focus on their border instead. `.dx-focus-ring`
  applies the same ring to custom widgets.

## Media: no layout shift

Reserve the box before media loads:

```html
<div class="dx-media-frame dx-aspect-photo">
  <img class="dx-blur-placeholder" data-loaded="false" …>
</div>
```

- Ratios: `.dx-aspect-square` 1/1, `-photo` 4/3, `-portrait` 4/5,
  `-video` 16/9, `-reel` 9/16, `-og` 1200/630.
- `.dx-media-frame` is the positioned, clipped, tinted frame; its
  `img`/`video` children fill it with `object-fit: cover`.
- Blur-up: `.dx-blur-placeholder` starts blurred and slightly scaled;
  set `data-loaded="true"` (or add `.dx-blur-loaded`) in the image's
  `load` handler to sharpen it.
- Long lists: `.dx-cv-auto` / `.dx-cv-post` / `.dx-cv-card` /
  `.dx-cv-row` apply `content-visibility: auto` with a reserved
  intrinsic size, so off-screen items skip rendering without the
  scrollbar jumping. Pick the variant closest to the row height.

## Avatar fallback

`frontend/components/Avatar.tsx` is the only avatar renderer. Order:
known bot logo → uploaded photo → bot initial disc → initials on
`.dx-avatar-initials` (accent-soft disc, accent-ink letters). A photo
that fails to load falls back to initials; the box is always square,
so photo and initials occupy identical space.

## App-level pieces

- `components/ErrorBoundary.tsx` wraps the shell in
  `app/layout.tsx`: a render crash shows a recoverable screen
  (Try again / Reload) instead of a blank page. Error details are
  logged, never displayed.
- `components/OfflineBanner.tsx` is mounted once in the layout and
  shows a fixed pill (`.dx-offline-banner`) only while the browser
  reports offline. Its `online`/`offline` listeners are passive, as
  are Avatar's `dixlen:*` listeners — handlers that never call
  `preventDefault` should always be registered `{ passive: true }`.
- Fonts: Inter is self-hosted by `next/font` with `display: "swap"`,
  so text paints in the fallback immediately; no Google Fonts origin
  is contacted, hence no font preconnect. The one preconnect in the
  layout warms the API origin (derived from `NEXT_PUBLIC_API_URL`
  when set) before the first feed/messages fetch.

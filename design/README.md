# Dixlen shared design system

`tokens.json` in the web repository is the single source of truth for colour, typography, spacing, radius, motion, icon and component sizes. The Android repository vendors an identical snapshot so it can build standalone; sync that snapshot from the web repository before an Android release and never edit generated files.

## Change a design value once

1. Edit `design/tokens.json` in the web repository.
2. Run `npm --prefix frontend run design:tokens` to regenerate web CSS.
3. Copy `design/tokens.json` and `design/generate.mjs` to `dixlen-android/design/`, then run `node design/generate.mjs --target=android` there.
4. Run the web check (`npm --prefix frontend run design:check`) and Android generator with `--check`.
5. Compare the same screen on web and Android at phone width before shipping either.

Generated outputs:

- Web: `frontend/app/design-tokens.css` (`--dixlen-*`, with `.dark` overrides)
- Android: `app/src/main/java/com/dixlen/android/DesignTokens.kt` (`DesignTokens.*`)

Component layout and behaviour that cannot be expressed as a token must follow `parity-checklist.md` in both repositories. A design change is not done until both platforms match or the difference is an explicit platform convention.

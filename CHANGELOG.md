# Changelog

All notable changes to Dixlen, newest first. Dixlen is in active
development with a small real user base and **no tagged releases yet**;
entries are grouped by the date work landed, taken from the commit
history. Nothing here is a roadmap promise.

## Unreleased

- Documentation: `SECURITY.md` (reporting route, scope, and the honest
  fact that there is no bug bounty), `CONTRIBUTING.md`,
  `CODE_OF_CONDUCT.md`, this changelog, and
  `docs/SECURITY-ARCHITECTURE.md` with security numbers verified
  against the code.

## 2026-12-13

- Token revocation: session JWTs now carry a token version
  (`users.token_version`, migration `0021`); password change, recovery
  reset, sign-out-everywhere, and account deletion invalidate every
  older token. Session lifetime is 30 days.
- WebSocket connections are ticket-only: a 60-second single-use ticket
  replaces the long-lived JWT in the URL.
- Encrypted E2E key backup in Settings, so a new device can restore
  the message key with a passphrase. Keys created from this date are
  extractable to make that backup possible; older keys remain
  non-extractable and cannot be backed up. Opening Dixlen on another
  browser no longer silently replaces the registered encryption key.
- Saved Messages (one permanent owner-only conversation per account)
  and server-backed saved posts.
- Public pages: Privacy (updated), Terms, Community Guidelines,
  Contact, FAQ, and an in-app Changelog; 13+ age confirmation at
  registration; accessibility work (alt text, keyboard navigation,
  contrast).
- Data export (`GET /me/export`), password-confirmed account deletion
  (`DELETE /me`), and personal invite links.
- PWA install support and splash polish; geometric-D logo everywhere.
- D1 quota fixes after the free-tier daily row-read limit was
  exhausted and login failed: missing indexes (migration `0020`),
  paged count queries, throttled purges, media served through the
  Cache API, and honest `503 d1_quota_exceeded` errors.
- Rate limits extended to media upload, post creation, and search;
  media types sniffed server-side by magic bytes.
- Reels: progressive playback with a draggable progress bar and
  hold-for-double-speed. Mobile navigation reduced to Home, Search,
  Reels, Messages, Profile.
- Removed Vikinger-template and demo leftovers from the repository.

## 2026-12-12

- Real accounts became the only way in: the demo persona entry was
  removed, guests land on the sign-in page, and the feed appears only
  after sign-in. Username + password with PBKDF2-SHA256 hashing and a
  one-time recovery code instead of email reset; no email collected.
- End-to-end encrypted 1:1 DM text (ECDH P-256 + AES-GCM, keys
  generated and stored on-device), with honest labelling: media,
  groups, channels, and AI-bot chats are not end-to-end encrypted.
- Telegram-grade chat: groups and channels with their own photos,
  reactions, pins, replies, forwards, voice notes, GIFs and saved
  GIFs, disappearing messages, nicknames, mute/archive, read
  receipts, typing, and presence over WebSocket.
- Labelled AI chat profiles (honestly offline until an API key is
  configured; never fake replies).
- Posts, reels with sound, 24-hour stories with Highlights, notes
  with DM replies, comments, reposts, shares into chat, scheduled
  posts, own-post stats, and post edit/delete.
- Real notifications for likes, reactions, comments, follows,
  reposts, and messages, with per-type preferences.
- Private accounts, Close Friends, block/mute lists, search with
  history and view counts, `/@username` profile links, and a merged
  Discover/Explore.
- Security groundwork: D1-backed rate limiting, WebSocket tickets,
  security headers, and recovery codes (migrations `0008`, `0010`).

## 2026-12-11

- Redesign as a familiar social network: Instagram-style mobile
  navigation with Reels in the centre, Explore grid, stories, and a
  Telegram-style pinned chat layout, with mobile overflow and
  layering fixes from live device checks.

## 2026-12-06

- Rebuild wave 1: new design system and shell/navigation (light
  default, first-class dark mode, violet `#615DFA`, Inter), feed
  switcher and composer, profile identity, groups v1, Discover, chat
  folders, and native gamification (XP, levels, quests, streaks).

## 2026-12-01 – 2026-12-05

- GitHub Pages demo rebuilt from the React app as a static export;
  login-loop and base-path fixes; Instagram turn (mobile nav, groups
  into chat, Explore, stories).
- Market review recorded: Dixlen survives as the home of one small,
  specific community first, not as a general network on day one.

## Before that

- Dixlen started as an open-source project built from scratch (not
  WordPress): a Rust (Axum) + PostgreSQL backend (`backend/`, now the
  local/future-VPS path) and a React frontend, licensed AGPLv3. The
  Cloudflare Workers + D1 backend (`backend-cloudflare/`) later became
  the production path.

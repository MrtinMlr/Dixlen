# Dixlen

<img src="frontend/public/logo.svg" width="96" alt="Dixlen logo" />

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Live](https://img.shields.io/badge/live-mrtinmlr.github.io%2FDixlen-brightgreen)](https://mrtinmlr.github.io/Dixlen/)
[![Backend: Cloudflare Workers](https://img.shields.io/badge/backend-Cloudflare_Workers-orange)](backend-cloudflare/)
[![Frontend: Next.js 16](https://img.shields.io/badge/frontend-Next.js_16-black)](frontend/)
[![Database: D1](https://img.shields.io/badge/database-Cloudflare_D1-blue)](backend-cloudflare/migrations/)

## Dixlen — a community for people who share what they love

[Dixlen](https://dixlen.com) is a social community — profiles, feed, reels, stories, groups, channels, direct messages, notifications — built from scratch (not WordPress). The whole project, API server included, is open source, so anyone can read, run, and audit it.

**Live:** [mrtinmlr.github.io/Dixlen](https://mrtinmlr.github.io/Dixlen/) — the frontend is a Next.js static export on GitHub Pages, built and deployed by GitHub Actions (`.github/workflows/deploy-pages.yml`) on every push to `frontend/**`. It is **not** a static demo: it talks to the live backend below, and accounts, posts and messages are real.

**Backend (live):** [dixlen-api.dixlen.workers.dev](https://dixlen-api.dixlen.workers.dev) — a Cloudflare Worker (`backend-cloudflare/`) with D1 (SQLite) for data and one Durable Object per conversation for realtime WebSocket fan-out (messages, typing, presence, read receipts). `GET /health` answers `{ok: true, db: "ok"}` from a light database probe. See [backend-cloudflare/README.md](backend-cloudflare/README.md) for the full API and deploy notes.

**Language: English-first, LTR.** Other languages (including Persian) come later, not at launch.

**Login-gated, intentionally:** the site entry is the sign-in page; guests are redirected to `/login` and the feed appears only after sign-in. A "Continue as guest" entry creates a separate real sample account each time (no password or recovery code; it cannot change its password, delete itself, or enable two-factor authentication, and creation is rate-limited), so reviewers can see the whole site without a personal account. Public profile and post links also render logged-out; everything else needs an account.

**Status:** in active development, no releases yet. Direct-message text is end-to-end encrypted (see below). Google/Apple sign-in is not connected — there is no OAuth and no email on file; accounts are username + password with a one-time recovery code.

## What is built

- **Accounts:** register/login (PBKDF2-SHA256 password hashing, HS256 JWT access tokens valid 15 minutes with rotating refresh tokens and token-family revocation on replay, optional TOTP two-factor authentication), recovery codes instead of email reset, private accounts, Close Friends, invite links (`/register/?ref=<username>`, attribution only), data export (`GET /me/export`, JSON), and password-confirmed account deletion (`DELETE /me`) that removes your posts and messages and invalidates every session.
- **Feed:** posts, reels and 24-hour stories, likes, post reactions, nested comments, reposts, shares, scheduled posts, polls, quote posts, saved collections, trending hashtags, view counts, highlights, notes, search (people + posts).
- **Chat:** 1:1 DMs, groups and channels over REST + WebSocket, reactions, pins, replies, forwards, voice notes, GIFs and saved GIFs, disappearing messages, nicknames, mute/archive, read receipts, typing and presence.
- **End-to-end encrypted DM text:** clients generate an EC P-256 keypair on-device, publish only the public key, and derive a shared key per peer (ECDH + AES-GCM). The server stores ciphertext and cannot read, search or forward those messages. Honest limits: media bytes (images, voice, files) are **not** end-to-end encrypted, metadata (who messaged whom, when) is visible to the server, and group/channel key distribution is not solved by the key directory alone.
- **Safety:** block and report, blocked/muted management in Settings, and D1-backed rate limiting on auth and write endpoints (register, login, reset, messages, likes, follows, comments, export, account deletion, …).
- **Notifications:** in-app list + unread badge for likes, reactions, comments, follows, reposts and DMs, with per-type preferences. No push notifications yet.
- **Media:** uploads up to 25 MB. R2 is not enabled on the account yet, so bytes are stored chunked in D1 behind the same API; enabling R2 is a binding change, not a code change. Upload speed is D1-bound until then.
- **Design:** light default with first-class dark mode, violet `#615DFA`, Inter, mobile bottom bar + desktop rail.

Not yet built: Google/Apple OAuth, email (no addresses are collected at all), push notifications, live streaming, long-form video, payments. The Rust + PostgreSQL backend in `backend/` is legacy: the earlier local-dev implementation and a possible future VPS path; it is **not** what serves production today — the Cloudflare backend is. The schema and API were kept portable so that move stays possible.

## Creating your Dixlen application

We welcome all developers to use our API and source code to run their own Dixlen instance. There are a few things we require from **all developers** for the moment.

1. **Bring your own secrets.** Set your own long random `JWT_SECRET` (a Worker secret, never a var or a commit). Never commit `.env` or any secret.
2. Please **do not** present your instance as the official Dixlen — or make sure your users understand that it is your own deployment.
3. Please remember to publish **your** code too in order to comply with the AGPLv3.

### API documentation

Base URL: `https://dixlen-api.dixlen.workers.dev` (live) or your own Worker. Authenticated requests send `Authorization: Bearer <jwt>`. The full surface is documented in [backend-cloudflare/README.md](backend-cloudflare/README.md); the essentials:

| Method | Path | Auth | Description |
| ------ | ---- | ---- | ----------- |
| GET | `/health` | — | Liveness + light DB probe (`{ok, db}`) |
| POST | `/auth/register` | — | Register `{username, password, display_name?, ref?}` → `{token, user, recovery_code, invited_by}`. Rate-limited |
| POST | `/auth/login` | — | Login `{username, password}` → `{token, user}`. Rate-limited |
| POST | `/auth/reset-password` | — | Reset with recovery code; consumes and rotates the code |
| GET | `/me` | ✅ | Own profile + counts + unread notifications + invite count/link |
| PATCH | `/me` | ✅ | Update `display_name`, `bio`, `is_private` |
| DELETE | `/me` | ✅ | Delete account permanently; body `{password}`. Deletes own posts/messages, invalidates all sessions |
| GET | `/me/export` | ✅ | Download all server-held data about me as JSON (E2E messages as ciphertext) |
| GET | `/me/invites` | ✅ | Invite count, personal invite link, invitees |
| GET | `/users/:username` | — | Public profile (+ `/posts`, `/reposts`, `/highlights`) |
| POST | `/posts` | ✅ | Create post/reel/story (idempotent via `client_id`, schedulable) |
| GET | `/posts`, `/search` | ✅ | Feed/explore post lists and search (people + posts) |
| POST | `/posts/:id/like` · `/reactions` · `/comments` · `/repost` · `/share` | ✅ | Post interactions |
| GET/POST | `/conversations` | ✅ | List chats; create DM/group/channel |
| GET/POST | `/conversations/:id/messages` | ✅ | History and send (plaintext or `enc: 1` ciphertext) |
| GET | `/conversations/:id/ws` | ✅ | WebSocket realtime (ticket or token) |
| POST | `/users/:username/block` · `/report` | ✅ | Block toggle / report |
| GET | `/notifications` | ✅ | Notifications + unread count |

Validation: username 3–24 chars (`a-z`, `0-9`, underscore, stored lowercase); password 8–128 characters. There is no email field.

### Build guide

You will require Node.js 20+.

1. Clone the source code:
   ```bash
   git clone https://github.com/MrtinMlr/Dixlen.git
   ```
2. Run the backend locally (Cloudflare Worker + local D1):
   ```bash
   cd backend-cloudflare
   npm install
   npm run db:migrate:local   # apply migrations/ to the local D1
   npm run dev                # wrangler dev
   npm run typecheck
   node scripts/live-check.mjs http://127.0.0.1:8787   # full API check
   ```
   For production deploys, apply new migrations to the remote D1 **before** deploying a Worker that uses them, and omit the `JWT_SECRET` binding from redeploy metadata or existing sessions invalidate. Details: [backend-cloudflare/README.md](backend-cloudflare/README.md).
3. Run the frontend:
   ```bash
   cd frontend
   npm install
   npm run dev          # http://localhost:3000
   npm run build:demo   # static export (what GitHub Actions deploys to Pages)
   ```
   The frontend reaches the API at `NEXT_PUBLIC_API_URL`, defaulting to the live workers.dev origin.

### Project structure

```
dixlen/
├── backend-cloudflare/   Cloudflare Worker API + D1 migrations + Durable Objects (production)
├── frontend/             Next.js 16 App Router + React 19 + Tailwind (static export → GitHub Pages)
├── backend/              Rust (Axum) + PostgreSQL — legacy, not production; possible future VPS path
├── design/               Shared web/Android design tokens + parity checklist
├── docs/                 ADRs (docs/adr/), self-hosting guide, security architecture, design reference
├── scripts/              DB backup + seed scripts
└── .github/workflows/    CI: build the frontend export and deploy it to GitHub Pages
```

Auth state lives in `frontend/lib/auth.tsx`; the real-account API client is `frontend/lib/real-api.ts` (session under its own localStorage keys), with siblings `posts-api.ts`, `social-api.ts`, `settings-api.ts`, `notifications-api.ts`, `highlights-api.ts`. E2E chat crypto is `frontend/lib/chat-crypto.ts`.

### Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Please keep changes small and focused, write what changed and why in your commit messages, and never include secrets. User-facing strings stay English-first. Security reports: [SECURITY.md](SECURITY.md) (no bug bounty); how auth, encryption, metadata, backups and hosting actually work: [docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md). Changes: [CHANGELOG.md](CHANGELOG.md).

## License

Dixlen is licensed under the GNU Affero General Public License v3 — see [LICENSE](LICENSE). If you modify Dixlen and let people use your version over a network, **section 13 of the AGPL** requires you to offer those users the corresponding source code of your modified version. Running your own copy: [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md). Why the stack looks the way it does: [docs/adr/](docs/adr/).

## Decided

- Production stack: Cloudflare Workers + D1 + Durable Objects API, Next.js static-export frontend on GitHub Pages (CI via GitHub Actions)
- Login gate: site entry is the login page; feed only after sign-in; guest sample-account entry and public profiles are the exceptions
- Auth: username + password (PBKDF2-SHA256), 15-minute JWT access tokens with rotating refresh, optional TOTP two-factor authentication, recovery code instead of email reset; no email collected, no OAuth yet
- DM text end-to-end encrypted (ECDH P-256 + AES-GCM, keys on-device); media not E2E yet
- Language of the API and site: English-first, LTR
- Eventual home: dixlen.com
- License: AGPLv3 (whole project open source, server included)

## Still open

- **Hosting:** the Cloudflare free tier carries the current scale. The Rust + Postgres VPS path (`backend/`) remains the option if/when Workers/D1 limits or media traffic (R2 still off) force a move.
- **dixlen.com:** the domain is not yet serving the app; the live home today is the GitHub Pages URL above.

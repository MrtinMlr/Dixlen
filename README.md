# Dixlen

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Live demo](https://img.shields.io/badge/demo-live-brightgreen)](https://mrtinmlr.github.io/Dixlen/)
[![Backend: Rust](https://img.shields.io/badge/backend-Rust-orange)](backend/)
[![Frontend: Next.js 16](https://img.shields.io/badge/frontend-Next.js_16-black)](frontend/)
[![PostgreSQL 16](https://img.shields.io/badge/database-PostgreSQL_16-blue)](docs/schema-draft.sql)

## Dixlen — a community for people who share what they love

[Dixlen](https://dixlen.com) is a social community — profiles, activity feed, friends, groups, direct messages, notifications, gamification-lite — built from scratch (not WordPress) in Rust + React. The whole project, API server included, is open source, so anyone can read, run, and audit it.

**Live demo:** [mrtinmlr.github.io/Dixlen](https://mrtinmlr.github.io/Dixlen/) — the feed, groups, and members pages as a static preview. No login, no posting there; that needs the live server (see below).

**Language: English-first, LTR.** Other languages (including Persian) come later, not at launch.

**Login-gated:** the site entry is the sign-in page; guests are redirected to `/login` and the feed appears only after sign-in.

**Status:** in active development. No real users yet, no releases yet. Direct messages are currently stored unencrypted in PostgreSQL; end-to-end encryption is a planned feature, not a present one. Google/Apple sign-in buttons exist in the UI but are not connected — they need real OAuth setup.

## Creating your Dixlen application

We welcome all developers to use our API and source code to run their own Dixlen instance. There are a few things we require from **all developers** for the moment.

1. **Bring your own secrets.** Copy `.env.example` to `.env` and set a long random `JWT_SECRET` and your own `DATABASE_URL`. Never commit `.env`.
2. Please **do not** present your instance as the official Dixlen — or make sure your users understand that it is your own deployment.
3. Please remember to publish **your** code too in order to comply with the AGPLv3.

### API documentation

Base URL: `http://127.0.0.1:3001` (local). Authenticated requests send `Authorization: Bearer <jwt>`. The frontend reaches the same API through its `/api` proxy.

| Method | Path | Auth | Description |
| ------ | ---- | ---- | ----------- |
| GET | `/health` | — | Liveness + DB status (`{"ok":true,"db":"ok"}`) |
| POST | `/auth/register` | — | Register: `{username, email, password}` (Argon2id hash). 201, 409 if taken |
| POST | `/auth/login` | — | Login: `{login, password}` (email or username). Returns `{token, user}` |
| GET | `/me` | ✅ | Own profile + email + points/counts |
| GET | `/profiles/:username` | — | Public profile + points/counts |
| PATCH | `/me/profile` | ✅ | Update `display_name, bio, avatar_url, cover_url, location, website` (empty string clears a field) |
| POST | `/posts` | ✅ | Create a post: `{body, image_url?}`. Awards 10 points |
| GET | `/feed` | — | Latest public posts, newest first. `?limit=20&before=<rfc3339>&before_id=<uuid>` (keyset pagination) |
| GET | `/posts/:id` | — | Post + its comments (flat, oldest first) |
| POST | `/posts/:id/reactions` | ✅ | Set/change my reaction: `{reaction}` — one of `like, love, haha, wow, sad, angry` |
| POST | `/posts/:id/comments` | ✅ | Comment: `{body, parent_id?}` (one-level replies). Awards 2 points |
| GET | `/groups` | — | List groups |
| POST | `/groups` | ✅ | Create a group |
| GET | `/groups/:slug` | — | Group detail |
| POST | `/groups/:slug/join` | ✅ | Join a group |
| DELETE | `/groups/:slug/join` | ✅ | Leave a group |
| GET | `/groups/:slug/feed` | ✅ | Posts inside a group |
| GET | `/members` | — | Member directory (`?q=` search) |
| POST | `/follows/:username` | ✅ | Follow; `DELETE` unfollows |
| GET | `/follows/:username/status` | ✅ | Both directions of a follow |
| GET | `/friends` | ✅ | Mutual friends |
| GET | `/friends/requests` | ✅ | Pending friend requests (`?direction=incoming|outgoing`) |
| POST | `/friends/requests` | ✅ | Send a friend request `{username}` |
| POST | `/friends/requests/:id/accept` | ✅ | Accept (creates mutual follows) |
| POST | `/friends/requests/:id/decline` | ✅ | Decline |
| POST | `/friends/:username/unfriend` | ✅ | Remove mutual follows + requests |
| GET | `/notifications` | ✅ | Notifications, newest first |
| POST | `/notifications/:id/read` | ✅ | Mark one read; `/notifications/read-all` marks all read |
| GET | `/conversations` | ✅ | My DM conversations |
| POST | `/conversations` | ✅ | Find or create a DM `{username}` |
| GET | `/conversations/:id/messages` | ✅ | Messages in a conversation |
| POST | `/conversations/:id/messages` | ✅ | Send a message `{body}` |
| GET | `/search` | — | Search users, groups, posts (`?q=`) |

Validation: username 3–30 chars, starts with a letter (letters/digits/underscore); email must look like an email; password minimum 8 characters. Post body 1–5000 chars, comment body 1–2000.

Points: creating a post awards 10 points, a comment 2 points (`points_ledger`; totals via the `user_points` view).

### Build guide

You will require Rust stable (rustup), Node.js 20+, and PostgreSQL 16.

1. Clone the source code:
   ```bash
   git clone https://github.com/MrtinMlr/Dixlen.git
   ```
2. Start PostgreSQL 16 and create the role and database (one-time setup):
   ```bash
   sudo apt-get install -y postgresql
   sudo pg_ctlcluster 16 main start
   su postgres -c "psql -c \"CREATE USER dixlen WITH PASSWORD '<pw>' LOGIN;\""
   su postgres -c "psql -c 'CREATE DATABASE dixlen_dev OWNER dixlen;'"
   ```
   PostgreSQL runs on `127.0.0.1:5432`, database `dixlen_dev`, user `dixlen`. A backup/restore helper lives in `scripts/backup-db.sh`.
3. Copy `.env.example` to `.env` and fill in real values (`.env` is gitignored — never commit it):
   ```bash
   DATABASE_URL=postgres://dixlen:change-me@localhost:5432/dixlen_dev
   JWT_SECRET=change-me-to-a-long-random-string
   JWT_EXPIRY_DAYS=7
   ```
4. Run the backend (migrations in `backend/migrations/` apply automatically at startup):
   ```bash
   export PATH="$HOME/.cargo/bin:$PATH"
   cargo run -p dixlen-api
   # → http://127.0.0.1:3001/health  {"ok":true,"db":"ok"}
   ```
5. In a second terminal, run the frontend:
   ```bash
   cd frontend
   npm install
   npm run dev      # http://localhost:3000 (development)
   npm run build && npm run start -- -p 3002   # production on :3002
   ```
   The login gate works correctly only in the production build; preview links should forward the production server on port 3002.
6. Sign in with a test account: `alice` / `bob`, password `secret123` (development seed data only; the sign-in page also has one-tap test-account buttons).

### Project structure

```
dixlen/
├── backend/        Rust — Axum API (port 3001)
├── frontend/       Next.js 16 App Router + React 19 + Tailwind (ports 3000 dev / 3002 prod)
├── docs/           schema draft, DB-choice note, migrations note, design reference, static Pages demo
├── scripts/        DB backup + seed scripts
├── market-review-2026-12-01.md   market review + zero-to-hundred build plan
└── .env            local secrets (DATABASE_URL, JWT_SECRET) — gitignored
```

- **Backend:** Rust, Axum + Tokio, PostgreSQL via sqlx. API only — no server-rendered pages.
- **Frontend:** Next.js App Router + TypeScript + Tailwind. The browser talks only to the frontend origin; `/api/*` is rewritten to the Rust API (`next.config.ts`), so a rotating preview URL can never leave the page calling a dead API address.
- **Database:** PostgreSQL 16 (local dev, see above).

Auth state lives in `lib/auth.tsx` (`AuthProvider`, JWT in `localStorage` under `dixlen_token` and in the `dixlen_token` cookie for the server-side login gate); API calls in `lib/api.ts`. Dark/light toggle: class-based (`.dark` on `<html>`, persisted in `localStorage`, set before first paint by an inline script in `app/layout.tsx`). Points ranks (`lib/rank.ts`): Newcomer → Regular → Contributor → Veteran → Legend.

> Note: the API exposes no badges endpoint yet (badges exist in the DB only), so the profile shows badge goals as locked — not fake earned badges.

### What is built

- Auth (Argon2id + JWT), profiles (avatar, cover, bio, stats, edit)
- Activity feed (text/image posts, 6 reactions, one-level comments)
- Friends: friend requests (send/accept/decline), mutual-friend list, unfriend — a friend is a mutual follow; plus follow/unfollow
- Groups (public/private, create, join/leave, post inside, members)
- Direct messages (1:1 conversations)
- Notifications (reactions, comments, follows, DMs), search (people + groups + posts), forums (groups as boards), settings
- Gamification-lite: points (post +10, comment +2, auditable ledger), ranks (Newcomer → Regular → Contributor → Veteran → Legend), badges in the DB
- Dark/light design (violet `#615DFA`, cyan `#23D2E2`, hex avatars, icon rails)

Not yet built: Google/Apple sign-in (buttons exist in the UI but are not connected — they need real OAuth setup), friend/group invites, end-to-end encrypted messages, moderation tooling, PWA.

### Contributing

Issues and pull requests are welcome. Please keep changes small and focused, write what changed and why in your commit messages, and never include secrets (`.env` is gitignored for a reason). User-facing strings stay English-first.

## License

Dixlen is licensed under the GNU Affero General Public License v3 — see [LICENSE](LICENSE).

## Decided

- Stack: Rust (Axum) API + Next.js frontend + PostgreSQL 16
- Database: PostgreSQL (chosen 2026-11-30 over MongoDB — the social graph is relational; see `docs/db-choice.md`)
- Auth: email/username + password (Argon2id), JWT (HS256, 7 days)
- Language of the API and site: English-first, LTR
- Eventual home: dixlen.com
- License: AGPLv3 (whole project open source, server included)

## Still open

- **Positioning: general social network** (decided 2026-11-30) — no audience baked into the product; the target-audience and member-acquisition discussion is deferred to later. The market review (`market-review-2026-12-01.md`) argues the opposite order: one small dense community first, then grow group by group.
- **Hosting:** Rust + Postgres need a VPS with persistent processes (shared PHP/cPanel hosting cannot run them). Decide at launch; develop locally first.

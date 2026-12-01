# Dixlen

A Vikinger-style social community — profiles, activity feed, friends,
groups, direct messages, notifications, gamification-lite — built from
scratch (not WordPress) in Rust + React, eventually hosted on
[dixlen.com](https://dixlen.com).

**Language: English-first, LTR.** Other languages (including Persian)
come later, not at launch.

**Login-gated:** the site entry is the sign-in page; guests are
redirected to `/login` and the feed appears only after sign-in.

**License:** GNU Affero General Public License v3 ([LICENSE](LICENSE)).
The whole project — API server included — is open source, so anyone can
read, run, and audit it.

**Status:** in active development. No real users yet; the live preview
runs on temporary tunnels while hosting is decided. Direct messages are
currently stored unencrypted in PostgreSQL; end-to-end encryption is a
planned feature, not a present one.

**Static preview:** full demo pages on GitHub Pages at
<https://mrtinmlr.github.io/Dixlen/> — the feed, groups, and members
pages from the frontend, styled with the Vikinger reference stylesheet
(`docs/demo-*.html`), plus a sample messages thread. No login, no
posting there; that needs the live server (see below). Some avatar /
reaction images are theme assets and are not included, so they show as
broken images in the demo — layout and styling are intact.

## Architecture

```
dixlen/
├── backend/        Rust — Axum API (port 3001)
├── frontend/       Next.js 16 App Router + React 19 + Tailwind (ports 3000 dev / 3002 prod)
├── docs/           schema draft, DB-choice note, migrations note, static Pages demo
├── scripts/        DB backup script
├── market-review-2026-12-01.md   market review + zero-to-hundred build plan
└── .env            local secrets (DATABASE_URL, JWT_SECRET) — gitignored
```

- **Backend:** Rust, Axum + Tokio, PostgreSQL via sqlx. API only — no
  server-rendered pages. Migrations in `backend/migrations/`, applied
  automatically at startup (see `docs/migrations.md`).
- **Frontend:** Next.js App Router + TypeScript + Tailwind. The browser
  talks only to the frontend origin; `/api/*` is rewritten to the Rust
  API (`next.config.ts`), so a rotating preview URL can never leave the
  page calling a dead API address.
- **Database:** PostgreSQL 16 (local dev, see below).

## What is built

- Auth (Argon2id + JWT), profiles (avatar, cover, bio, stats, edit)
- Activity feed (text/image posts, 6 reactions, one-level comments)
- Friends: friend requests (send/accept/decline), mutual-friend list,
  unfriend — a friend is a mutual follow; plus follow/unfollow
- Groups (public/private, create, join/leave, post inside, members)
- Direct messages (1:1 conversations)
- Notifications (reactions, comments, follows, DMs), search
  (people + groups + posts), forums (groups as boards), settings
- Gamification-lite: points (post +10, comment +2, auditable ledger),
  ranks (Newcomer → Regular → Contributor → Veteran → Legend),
  badges in the DB
- Dark/light design at Vikinger level (violet `#615DFA`, cyan `#23D2E2`,
  hex avatars, icon rails)

Not yet built: Google/Apple sign-in (buttons exist in the UI but are
not connected — they need real OAuth setup), friend/group invites,
end-to-end encrypted messages, moderation tooling, PWA.

## Run locally

### Prerequisites

- Rust stable (rustup) — `cargo --version`
- Node.js 20+ — `node --version`
- PostgreSQL 16 — `psql --version`

### PostgreSQL (local dev)

```bash
# Ubuntu/Debian:
sudo apt-get install -y postgresql
sudo pg_ctlcluster 16 main start

# One-time setup (creates role + database; password is generated
# randomly and written to .env — never commit .env):
#   su postgres -c "psql -c \"CREATE USER dixlen WITH PASSWORD '<pw>' LOGIN;\""
#   su postgres -c "psql -c 'CREATE DATABASE dixlen_dev OWNER dixlen;'"
# Then create .env (see below). A backup/restore helper lives in
# scripts/backup-db.sh.
```

PostgreSQL runs on `127.0.0.1:5432`, database `dixlen_dev`, user
`dixlen`.

### Environment (.env)

Copy `.env.example` to `.env` and fill in real values (`.env` is
gitignored — never commit it):

```bash
DATABASE_URL=postgres://dixlen:change-me@localhost:5432/dixlen_dev
JWT_SECRET=change-me-to-a-long-random-string
JWT_EXPIRY_DAYS=7
```

### Backend

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo run -p dixlen-api
# → http://127.0.0.1:3001/health  {"ok":true,"db":"ok"}
```

### Frontend

```bash
cd frontend
npm install
npm run dev      # http://localhost:3000 (development)
npm run build && npm run start -- -p 3002   # production on :3002
```

The login gate works correctly only in the production build; preview
links should forward the production server on port 3002.

Test accounts (development seed data only): `alice` / `bob`, password
`secret123`. The sign-in page also has one-tap test-account buttons.

Pages (all English, LTR):

| Page | What it does |
| ---- | ------------ |
| `/` (Feed) | After sign-in: composer + feed with keyset "Load more"; each post has 6 reactions + comments (view/add/reply, one level) |
| `/login` | Sign-in (email or username + password), Google/Apple buttons (UI only), test-account quick fill |
| `/register` | Sign-up (username/email/password); auto-signs in after creating the account |
| `/u/[username]` | Public profile: cover/avatar/bio/location/website, stats (posts/followers/following/points), rank + progress, badge goals; own profile gets an edit form (PATCH /me/profile) |
| `/groups` | Real groups from the API: search, sort, grid/list, create, join/leave |
| `/groups/[slug]` | Group detail: members, group feed + composer |
| `/members` | Member directory with search and follow/unfollow |
| `/friends` | Mutual friends (following/followers) and pending friend requests |
| `/messages` | Direct-message conversations; `/messages/[id]` is the chat thread |
| `/notifications` | In-app notifications, mark read / read all |
| `/forums` | Groups listed as forum boards |
| `/search` | Search people, groups, and posts |
| `/settings` | Edit profile, sign out |
| `/posts/[id]` | Single post with comments |

Auth state lives in `lib/auth.tsx` (`AuthProvider`, JWT in
`localStorage` under `dixlen_token` and in the `dixlen_token` cookie
for the server-side login gate); API calls in `lib/api.ts`.
Dark/light toggle: class-based (`.dark` on `<html>`, persisted in
`localStorage`, set before first paint by an inline script in
`app/layout.tsx`). Points ranks (`lib/rank.ts`): Newcomer → Regular →
Contributor → Veteran → Legend.

> Note: the API exposes no badges endpoint yet (badges exist in the DB
> only), so the profile shows badge goals as locked — not fake earned
> badges.

## API endpoints

Base URL: `http://127.0.0.1:3001`. Authenticated requests send
`Authorization: Bearer <jwt>`. The frontend reaches the same API
through its `/api` proxy.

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

Validation: username 3–30 chars, starts with a letter
(letters/digits/underscore); email must look like an email; password
minimum 8 characters. Post body 1–5000 chars, comment body 1–2000.

Points: creating a post awards 10 points, a comment 2 points
(`points_ledger`; totals via the `user_points` view).

## Decided

- Stack: Rust (Axum) API + Next.js frontend + PostgreSQL 16
- Database: PostgreSQL (chosen 2026-11-30 over MongoDB — the social
  graph is relational; see `docs/db-choice.md`)
- Auth: email/username + password (Argon2id), JWT (HS256, 7 days)
- Language of the API and site: English-first, LTR
- Eventual home: dixlen.com
- License: AGPLv3 (whole project open source, server included)

## Still open

- **Positioning: general social network** (decided 2026-11-30) — no
  audience baked into the product; the target-audience and
  member-acquisition discussion is deferred to later. The market
  review (`market-review-2026-12-01.md`) argues the opposite order:
  one small dense community first, then grow group by group.
- **Hosting:** Rust + Postgres need a VPS with persistent processes
  (shared PHP/cPanel hosting cannot run them). Decide at launch;
  develop locally first.

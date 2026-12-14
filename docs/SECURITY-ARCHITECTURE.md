# Dixlen security architecture

What is actually implemented, verified against the code, with the limits
stated as plainly as the protections. Numbers below come from the source
files named next to them; if this document and the code ever disagree,
the code wins and this document is the bug.

Last verified against the code: 14 December 2026.

## System shape

- **Frontend:** Next.js static export on GitHub Pages
  (`frontend/`). It talks to the API over HTTPS; there is no
  server-side frontend holding secrets.
- **API:** one Cloudflare Worker (`backend-cloudflare/src/index.ts`,
  zero runtime dependencies, WebCrypto only) with Cloudflare D1
  (SQLite) as the source of truth and one Durable Object per
  conversation for realtime WebSocket fan-out (messages, typing,
  presence, read receipts). The WebSocket carries events only;
  messages persist via REST into D1 first.
- **Media:** R2 is not enabled on the account yet, so uploaded bytes
  (25 MB cap, `MAX_MEDIA_BYTES` in `backend-cloudflare/src/index.ts`)
  are stored chunked in D1 behind the same API. `GET /health` is
  deliberately minimal (`{ok, db}`) and does not advertise the
  storage mode. Media is served from
  `/media/<key>` where the key contains an unguessable UUID; anyone
  who has the full URL can fetch the file. That is a deliberate
  trade-off so plain `<img>` tags work, and it means a leaked media
  URL is a leaked file.
- **Accounts:** username + password only. No email address or phone
  number is collected, there is no OAuth, and therefore no email
  password reset (see recovery codes below).

## Passwords

Source: `backend-cloudflare/src/auth.ts`.

- PBKDF2-HMAC-SHA256, **100,000 iterations**, **16-byte (128-bit)
  random salt per password**, 256-bit derived key. The iteration
  count is stored per user (`password_iterations`), so it can be
  raised later without invalidating existing hashes.
- Honest limit: OWASP currently recommends 600,000 iterations for
  PBKDF2-SHA256. 100,000 is a Workers Free CPU-budget compromise,
  documented in the code as not the final production setting. The
  upgrade path is paid Workers or the Rust/VPS backend, plus
  transparent rehash-on-login once the budget allows.
- Verification compares in constant time. Login for an unknown user
  runs the same PBKDF2 cost as a real check, so the response is not
  a username-existence timing oracle.
- Passwords must be 8–128 characters. There is no breached-password
  check.

## Recovery codes

Source: `backend-cloudflare/src/auth.ts`.

- Because there is no email, account recovery is a code of the form
  `XXXX-XXXX-XXXX` from a 32-character unambiguous alphabet:
  12 characters × 5 bits = **60 bits of entropy**.
- The code is shown exactly once (at registration, rotation, or
  reset). Only a SHA-256 hash is stored, salted with the username
  (`dixlen-recovery-v1:<username>:<code>`), so the operator cannot
  show it again and a hash cannot be replayed against another
  account. A fast hash is acceptable here only because the code
  itself has 60 bits of entropy; online guessing is rate-limited.
- Using a code consumes and rotates it. Losing both the password and
  the code means the account is unrecoverable — by design, and stated
  to the user at signup.

## Session tokens

Source: `backend-cloudflare/src/auth.ts`, `authenticate()` in
`backend-cloudflare/src/index.ts`.

- HS256 JWT signed with a Worker secret (`JWT_SECRET`, never a var or
  a commit). **Lifetime is 30 days** (`JWT_TTL_SECONDS = 60*60*24*30`).
  Older docs that say 7 days are stale.
- Verification pins `alg` and `typ`, rejects purpose-scoped tokens,
  future `iat` (60 s skew), and any lifetime longer than the 30-day
  TTL, even with a valid signature.
- **Revocation exists.** Each token carries a `tv` (token version)
  claim that must equal `users.token_version` (migration
  `0021_token_version.sql`). Changing the password, resetting it with
  a recovery code, `POST /auth/logout-all`, and deleting the account
  all bump or remove that version, killing every older token. A
  15-second in-isolate cache bounds the revocation delay in a warm
  isolate; a fresh isolate rejects immediately.
- There is no refresh-token rotation and no per-device session list:
  revocation is all-or-nothing per account.
- On the client the token lives in `localStorage` with a JavaScript-
  written `dixlen_token` cookie mirror (so the cookie is not
  `HttpOnly`). Any script running on the Dixlen origin could read it.
  That makes XSS the critical client-side risk, and it is why user
  content rendering and media content-type handling matter. Moving
  to `HttpOnly` cookies needs a same-site API domain, which the
  current GitHub Pages + `workers.dev` split does not have.
- WebSocket connections do not take the JWT in the URL. The client
  mints a **60-second, single-use ticket** (`POST
  /conversations/:id/ws-ticket`); only its SHA-256 hash is stored,
  and consuming it is atomic. The legacy `?token=` route was removed
  on 2026-12-13 because URLs land in logs and history.

## Rate limiting

Source: `backend-cloudflare/src/ratelimit.ts`.

- D1-backed fixed-window limits (global across Worker isolates) on
  auth and write endpoints: register, login, password reset,
  recovery-code rotation, messages, likes/follows/reposts/comments,
  post creation, media upload, search, export, account deletion,
  logout-all, WS tickets, and more.
- Bucket keys are SHA-256 hashes of the identifier, so raw IP
  addresses are not stored in the rate-limit table.
- Honest approximations: fixed windows allow up to 2× the limit
  across a window boundary, and the limiter **fails open** if D1
  errors (in which case login itself is down anyway, since it reads
  D1).

## End-to-end encryption: exactly what it covers

Source: `frontend/lib/chat-crypto.ts`.

- **Covered:** text and captions of 1:1 direct messages, once both
  people have a published key. Each account has one ECDH **P-256**
  device keypair generated on-device; only the public JWK is uploaded
  (`PUT /me/public-key`). The per-DM key is ECDH → HKDF-SHA256
  (salt = conversation id, info = `dixlen-dm-v1`) → **AES-GCM-256**,
  with a fresh **96-bit IV** per message. The server stores
  ciphertext (`enc: 1`) and cannot read, excerpt, search, or forward
  it; previews say "Encrypted message" and edit/forward of encrypted
  rows are rejected.
- **Not covered, server-readable:** media bytes (photos, video,
  voice notes, files), sticker ids, GIF URLs, shared-post ids, voice
  durations. **Groups, channels, and AI-bot chats are not
  end-to-end encrypted at all** — there is no group key protocol yet,
  and the UI and Privacy page say so.
- **Plaintext fallback:** if the peer has no key yet (for example an
  old cached client), DM text is sent in readable form and the chat
  UI says so. Encryption is not silently downgraded when this device
  is not the account's registered encryption device — that path
  refuses to send instead.
- **No forward secrecy, no post-compromise security.** One static
  device key per account means whoever obtains that private key can
  decrypt every DM text ever encrypted to it. There is no ratchet,
  no per-message key rotation, and no key-transparency or
  safety-number verification UI: you trust the server's key directory
  to give you the right public key for a username. A malicious or
  compelled server could substitute a key for a *future* conversation
  partner; it cannot retroactively decrypt ciphertext it already
  holds. This is materially weaker than Signal, and we do not claim
  otherwise.

### Key storage

- The private key is stored in **IndexedDB** (`dixlen-e2e` database),
  one keypair per account on that device. There is no automatic
  multi-device sync.
- Keys created **before 2026-12-13 are non-extractable**: page scripts
  can derive with them but never read their bytes. The cost is that
  they cannot be backed up or moved, ever.
- Keys created **from 2026-12-13 on are extractable**, deliberately,
  so the owner can make an encrypted key backup. The trade-off is
  real: any script running on the Dixlen origin could export the
  private key. We accepted it so a lost device no longer means lost
  message history, and the code comments say so. Older statements
  that Dixlen keys are simply "non-extractable" are out of date.
- **Encrypted key backup:** the private-key JWK is encrypted on-device
  with a key derived from a user-chosen passphrase
  (PBKDF2-HMAC-SHA256, **310,000 iterations**, fresh 16-byte salt and
  12-byte IV per backup → AES-GCM-256). Only the opaque blob is
  stored server-side (`PUT /me/key-backup`); the passphrase never
  leaves the device. A lost passphrase means an unrecoverable backup.
  Note the backup blob is only as strong as the passphrase: anyone
  who obtains the blob (including the server operator) can guess
  passphrases offline against 310k-iteration PBKDF2, so a weak
  passphrase is a weak backup.
- Opening Dixlen on another browser does not silently replace the
  registered key; a differing server key is reported as a mismatch
  and replacing it is an explicit user action. Without a backup, a
  new device gets a new key and older encrypted messages show
  "Can't decrypt on this device" there.

## Metadata the server can see

Encryption hides DM text, not the shape of your activity. The server
(and therefore the operator, and Cloudflare as host) can see:

- Who messaged whom, in which conversation, and when; conversation
  membership for groups and channels; message kind and ciphertext
  size; reply/forward/pin relationships; reactions; read receipts,
  typing, and presence events while connected.
- Everything that is not DM text: posts, comments, captions on posts,
  profile data, follows, likes, group/channel/AI-bot messages, media
  bytes and their names, sizes, and types.
- Public keys, the encrypted key-backup blob, password and recovery-
  code hashes, notification contents and preferences, blocks, mutes,
  reports, and invite attribution.
- Connection-level data that any host necessarily processes (IP
  address, TLS and HTTP metadata) at Cloudflare's edge. Dixlen's own
  rate limiter stores only hashed bucket keys, but that does not
  make connections anonymous to the hosting provider.

There is no sealed-sender, no metadata padding, and no attempt to hide
the social graph from the server. If that is your threat model, Dixlen
is not the right tool yet.

## Data export and deletion

- `GET /me/export` returns the server-held data about you as JSON.
  End-to-end encrypted messages stay ciphertext in the export, because
  the server cannot decrypt them.
- `DELETE /me`, confirmed with your password, permanently deletes the
  account, your posts and messages, and invalidates every session.
  By design, groups/channels you owned continue without an owner,
  people you invited keep their accounts, and media of yours that
  someone else still uses in their own content stays so their content
  does not break. Deletion is from the live database; copies in
  operator backups age out with backup rotation (below), they are not
  surgically erased the same day.

## Backups and disaster recovery

- The operator export script (`backend-cloudflare/scripts/backup-d1.py`)
  dumps the whole production D1 database — including password hashes,
  message/post content, and media chunks while media lives in D1 —
  to a private, gitignored local directory, and **keeps the newest 7
  backups**, deleting older ones.
- Honest limits: the script is run manually by the operator; there is
  no schedule, monitoring, or restore script in this repository, and
  no documented, rehearsed restore procedure. "Keep 7" is a rotation
  count, not a retention guarantee in days — seven backups taken in
  one week and seven taken in a year are very different safety nets.
  Backups are only as safe as the operator machine they sit on.
- Disaster recovery today is therefore: redeploy the Worker from this
  repository, recreate D1, apply `backend-cloudflare/migrations/`,
  and re-import the newest export by hand. Sessions would not survive
  a lost `JWT_SECRET`; DM ciphertext would survive, but only devices
  still holding their private keys could read it.

## Cloudflare dependency

Dixlen's production availability is Cloudflare's availability, plus
GitHub Pages for the frontend:

- Workers, D1, and Durable Objects are proprietary Cloudflare
  services. The code is portable in spirit (plain fetch handler,
  WebCrypto, SQLite schema, zero runtime dependencies) and a Rust +
  PostgreSQL backend exists in `backend/` as the earlier local
  implementation and possible VPS path, but production has never run
  anywhere else. Treat "self-hostable" as "the source is here and the
  seams are clean", not as a tested one-command install.
- Free-tier quotas are a real, already-observed failure mode: on
  2026-12-13 the D1 daily row-read quota was exhausted and login
  failed until the quota reset. The queries were fixed and quota
  errors now return an honest `503 d1_quota_exceeded`, but the ceiling
  itself remains until the project pays for a plan or moves.
- The live API origin is a `workers.dev` subdomain and the live
  frontend is a `github.io` URL; `dixlen.com` does not serve the app
  yet. Anyone evaluating Dixlen should know the canonical home is
  still those two provider URLs.

## License and operator obligations (AGPL)

Dixlen is licensed under the **GNU Affero General Public License v3**
(see [LICENSE](../LICENSE)). If you run a modified Dixlen as a network
service, AGPL section 13 requires you to offer your users the
corresponding source of your modified version. In practice, for any
operator:

1. Bring your own secrets — a long random `JWT_SECRET` as a Worker
   secret, never committed. Never reuse the production instance's
   secrets, database, or user data.
2. Publish your modified source and make the offer visible to your
   users, as the license requires.
3. Do not present your instance as the official Dixlen; make sure your
   users understand it is your deployment, with your privacy practices
   and your operator access to their metadata and non-encrypted
   content.

This section is a plain-language pointer, not legal advice; the
license text governs.

## Sustainability, honestly

- There are **no ads, no trackers, and no analytics** in Dixlen, no
  paid plans, and no payments code. User data is not sold; there is
  no advertiser to sell it to.
- There is also currently **no revenue and no funding mechanism** in
  the product — no donations integration, no subscriptions, no
  grants. The service runs on Cloudflare and GitHub free tiers, and
  any costs (domain, future paid tiers) are borne by the operator
  personally.
- That is sustainable exactly as long as free tiers and one operator's
  spare time hold out, and the 2026-12-13 quota outage shows where
  that ends. If a funding model ever appears — paid plans, donations,
  or anything else — it will be documented here and in the Privacy
  page before it touches users, and "no ads, no trackers" is the
  commitment any model has to fit inside, not a launch promotion.

## Reporting

See [SECURITY.md](../SECURITY.md). There is no bug bounty and no
security email; private reports go through GitHub.

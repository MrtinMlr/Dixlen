# Dixlen API — Cloudflare backend

بک‌اند دیکسلن روی کلودفلر: ثبت‌نام، DM، گروه، کانال، ری‌اکشن، پین، مدیا، پست و کانتکت‌های AI. رایگان، بدون کارت بانکی. بک‌اند Rust + Postgres مسیر بعدی روی VPS می‌مونه؛ اسکیما و API طوری طراحی شدن که قابل انتقال باشن.

Backend on Cloudflare: Workers (API) + D1 (SQLite) + Durable Objects (one WebSocket room per conversation: realtime fan-out, presence, typing) + media storage (R2-ready, D1 fallback — see below). Zero runtime dependencies — plain Worker fetch handler + WebCrypto. v4 adds an E2E key directory + encrypted DM text, post shares, voice notes, GIF messages and saved GIFs (see "Encryption scope" below).

## وضعیت دیپلوی / Deploy status

- **Live: https://dixlen-api.dixlen.workers.dev**
- D1 database `dixlen`, id `608fae61-dfcc-4a99-addc-8b055a58e967`. Migrations `0001_init.sql` … `0009_conversation_avatar.sql` applied (2026-12-12, statement-by-statement via API; pre-existing users/conversations/messages/reactions preserved across the `0006`/`0007` messages-table rebuilds). `0004_likes_follows.sql` + `0005_post_views.sql` (likes, follows, view counts), `0006_e2e_share_gifs_voice.sql` (public keys, enc/iv, post shares, voice, saved GIFs), `0007_gif_kind.sql` (kind `gif`), `0008_security.sql` (rate limits, WS tickets), `0009_conversation_avatar.sql` (`conversations.avatar_key`). `GET /health` reports `api_version: 4`.
- `JWT_SECRET` is a Worker secret binding; its value exists only in Cloudflare. **Redeploys must omit the JWT_SECRET binding from upload metadata or existing sessions invalidate** (verified 2026-12-12: a token issued before the v2 deploy still worked after it).
- Deployed through the Cloudflare API with the `custom.cloudflare` connector helper, because wrangler cannot use the stored token. Steps + warnings: `~/workspace/custom-connectors/custom.cloudflare/CONNECTOR.md`.
- **R2 is not enabled on the account yet** (API: 403 code 10042, "Please enable R2 through the Cloudflare Dashboard"). Media uploads therefore store bytes chunked in D1 behind the same API; `GET /health` reports `media_storage: "d1"`. See "Media / R2" below.
- Live check: `node scripts/live-check.mjs [baseUrl]` registers throwaway users and exercises the whole surface (190 checks incl. repost/search/nickname/disappearing-expiry/block/anon-profile/4.5MB+9MB byte-verified uploads, plus v4: real ECDH P-256 + AES-GCM encrypt/decrypt roundtrip through the key directory, ciphertext-only history, safe previews, post/reel share, voice, GIF + saved GIFs). Passed locally (wrangler dev) and against production on 2026-12-12; a pre-deploy token still worked after the v4 deploys (secret binding omitted). Test users (`t_*`, `pre_v2_*`, `pre_v3_*`, `t_pre_v4_*`, `probe_*`, `wsd_*`) remain in D1, harmless; the script now deletes every post it creates (finally-style cleanup, even on failure), and test-pattern authors (`wsd_*`, `t_*`, `wire_*`, `lk2_*`, `*test*`) are excluded server-side from feed/explore/reels/search (bots stay).
- Frontend: `NEXT_PUBLIC_API_URL=https://dixlen-api.dixlen.workers.dev`.

## معماری / Architecture

- پیام با REST در D1 ذخیره می‌شه، بعد از طریق Durable Object همان گفتگو broadcast می‌شه. WebSocket فقط ایونت می‌بره، نه منبع حقیقت؛ D1 منبع حقیقته.
- Messages persist via REST into D1, then broadcast via the conversation's Durable Object (DM, group and channel rooms work identically). The WebSocket carries events only.
- Auth: PBKDF2-SHA256 (100k iterations, per-user salt, count stored per user) + HS256 JWT (7 days).
- DM get-or-create is idempotent (deterministic conversation id). Message send is idempotent via `client_id` (optional now; server generates one if omitted).
- Soft delete: `deleted_at` set, body/media blanked, row stays so replies/pins keep context.
- Per-user chat prefs (mute / clear-history / delete-chat) live in `conversation_prefs` and only affect the owner's list/history.

## Endpoints

Auth: `Authorization: Bearer <token>` everywhere except register/login/health, `GET /media/<key>` (public by unguessable key, so `<img>` tags work) and public profiles `GET /users/:username` (+ `/posts`, `/reposts`; a valid token personalizes `reposted_by_me`/`blocked_by_me`, no/invalid token = anonymous). WS uses `?token=`. Errors: `{error:{code,message}}` — always JSON with CORS headers, including 413 `too_large`, 502 `storage_failed` and unhandled 500 `internal`. Timestamps are epoch ms. Conversation ids in URLs must be `encodeURIComponent`-ed (DM ids contain `:`). Post objects everywhere carry `author_id`, `author_username`, `author_display_name`, `author_avatar_url`, `author{...}`, `repost_count`, `reposted_by_me`.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | `{username, password, display_name?}` → 201 `{token, user}` |
| POST | `/auth/login` | `{username, password}` → `{token, user}`; bots always 401 |
| GET / PATCH | `/me` | GET = own profile payload (below); PATCH `{display_name?, bio?}` (bio ≤280) |
| POST | `/me/avatar` | raw image body or multipart `file`/`avatar`, ≤5 MB → `{avatar_key, avatar_url, user}` |
| PUT | `/me/public-key` | `{public_key: <EC P-256 JWK {kty,crv,x,y}>}` (object or JSON string) → `{ok, username, public_key}`; `{public_key: null}` clears; bad shape 400 `bad_public_key` |
| GET | `/users/:username/public-key` | **auth required** → `{username, public_key}` (parsed JWK object or null); 404 unknown user. `public_key` also rides on user objects (`/me`, profiles, search, contacts, participants, DM create, post author) and as `other_public_key` in the conversation list |
| GET / POST / DELETE | `/me/gifs` | saved GIFs, per user. GET → `{gifs:[{url, created_at}]}` newest first; POST `{url}` (https URL or `dixlen-gif:<id>`) → 201 `{ok, gif:{url, created_at}}`, duplicate 200 idempotent, cap 500; DELETE `{url}` body or `?url=` → `{ok, url, deleted}`; bad value 400 `bad_gif_url` |
| GET | `/users/search?q=` | bots first; user objects include `avatar_url`, `display_name`, `is_bot`, `post_count`, `follower_count` (0 — no follow system yet) |
| GET | `/search?q=` | `{users:[...post_count, follower_count], posts:[...]}` — posts match caption or author username/display name; stories and test-pattern authors excluded |
| GET | `/users/:username?limit=` | **public (anon ok)** `{user, counts, posts, reels, reposts}`; user incl. `bio`, `avatar_url`, `joined_at`, `is_bot`, `post_count` (posts+reels), `reel_count`, `repost_count`, `follower_count`, `following_count`, `blocked_by_me`; `counts {posts, reels, stories, reposts, followers, following, ...}`; tabs newest first, reposts are full post objects with `reposted_at` |
| GET | `/users/:username/posts?kind=&limit=` | public (anon ok); no kind = posts+reels (no stories), `kind=story` = this user's stories under 24h |
| GET | `/users/:username/reposts?limit=` | public (anon ok) |
| POST | `/users/:username/block` | toggles → `{blocked, username}`; blocked user gets 403 `blocked` on DM create, and DM send is 403 in either direction while a block exists |
| POST | `/users/:username/report` | `{reason?}` (≤500) stores a `reports` row → `{ok:true, report_id, username}` |
| GET | `/contacts` | DM partners by last message desc; `last_active_at` = their last sent message to me (no global presence) |
| POST | `/media` | raw body + `Content-Type` + `X-Filename`, **or** multipart `file`/`media`/`upload` field, ≤25 MB → 201 `{key, url, size, content_type, name, storage}`; 413 `too_large`, 400 `empty_upload`/`bad_upload`, 502 `storage_failed` |
| GET | `/media/<key>` | public, immutable cache headers |
| POST / GET | `/posts` | POST `{kind: post\|reel\|story, caption?, media_key?, media_type?}`; GET `?kind=&limit=&before=` explore feed, newest first, test-pattern authors excluded (bots kept); no kind excludes stories, `kind=story` returns only stories younger than 24h (expired stories are filtered everywhere and hard-deleted opportunistically) |
| GET | `/posts/:id` | public (anon ok, token personalizes like/repost state) → `{post}`; 404 if missing or an expired story |
| DELETE | `/posts/:id` | own only (also deletes its reposts) |
| POST | `/posts/:id/repost` | toggles → `{post_id, reposted, repost_count, post}` |
| POST | `/conversations/dm` | `{username}` → `{conversation_id, kind, user}` (works for bots) |
| POST | `/conversations/group` / `/channel` | `{title, usernames[]}` → 201 `{conversation_id, conversation, participants}` |
| GET | `/conversations` | list: kind/title/owner/role/member_count/muted/unread/last_* (`last_body` is a safe preview — `Encrypted message`/`Shared a post`/`Shared a reel`/`Voice message`/`GIF`, never ciphertext — plus `last_kind`, `last_enc`, `last_post_id`, `last_duration_ms`, `last_sender_id`, `last_deleted_at`, `last_at`)/pinned_message (same safe preview + `enc`/`post_id`/`duration_ms`)/other_* incl. `other_public_key` (DM) + `disappearing_seconds` + `nicknames` (mine) |
| GET | `/conversations/:id` | conversation meta incl. pinned preview, `disappearing_seconds`, `nicknames`, `avatar_key`/`avatar_url` |
| PATCH | `/conversations/:id/avatar` | multipart `file`/`avatar` (or raw image body), ≤5 MB → `{avatar_key, avatar_url, conversation}`; group/channel owner/admin only (member 403, DM 400 `dm_no_avatar`); `avatar_key`/`avatar_url` also ride on the conversation list, create responses, participants and thread payloads |
| PUT | `/conversations/:id/nickname` | `{username, nickname}` (≤50, empty clears; target must be a participant) → `{ok, username, nickname, nicknames}`; nicknames are private to the setter and appear in list/info/history/participants (`nickname` per participant) |
| PUT | `/conversations/:id/disappearing` | `{seconds}` ∈ 0/3600/86400/604800/2592000 (1 = test value); any participant, channel owner only; new messages get `expires_at`, expired are hard-deleted on history/list/read/meta access; broadcasts `disappearing:update` |
| GET / POST | `/conversations/:id/participants` | POST `{usernames[]}` — group: any member; channel: owner/admin; DM: 400 |
| GET | `/conversations/:id/messages?before=&limit=` | oldest→newest; `{messages, pinned_message, nicknames, conversation}`; respects my clear-history; message objects include `expires_at` |
| POST | `/conversations/:id/messages` | `{body?, kind?, client_id?, reply_to_id?, sticker_id?, media_key?/media_url?, media_name?, media_mime?, media_size?, enc?, iv?, post_id?, duration_ms?/duration?}`; kinds `text` (default), `sticker`, `image`, `file`, `post_share`, `voice`, `gif`; channel members get 403 `channel_read_only`; bot DM adds `system_note` + `bot_offline` |
| — enc | `kind: text, enc: 1, iv, body: <base64 ciphertext>` | ciphertext stored as-is (≤64k chars, base64/base64url; plaintext rules skipped), `iv` 8–64 chars required (400 `bad_iv`/`bad_body`/`bad_enc`); enc on non-text kinds 400. Not editable, not forwardable (400 `not_editable`/`encrypted_not_forwardable`) |
| — post_share | `{kind: "post_share", post_id, body?: caption}` | post must exist (400 `bad_post_id`, 404 `post_not_found`); message embeds `post` summary (below) |
| — voice | `{kind: "voice", media_key, duration_ms}` | audio uploaded via `POST /media` first; `duration` accepted as alias (integer = ms, fractional = seconds); 1–3600000 ms (400 `bad_duration`/`media_required`/`bad_media_mime` when `media_mime` is not `audio/*`) |
| — gif | `{kind: "gif", media_url: "dixlen-gif:<id>"}` | built-in GIF pack ref, or https `media_url`, or uploaded `media_key`; bad ref 400 `bad_gif_url` |
| PATCH / DELETE | `/conversations/:id/messages/:mid` | own only; PATCH `{body}` sets `edited_at`; DELETE soft-deletes |
| POST / DELETE | `/conversations/:id/messages/:mid/reactions` | POST `{emoji}` toggles; DELETE `?emoji=` removes |
| POST | `/conversations/:id/messages/:mid/forward` | `{to_conversation_id}` → 201 new message in target |
| POST | `/conversations/:id/pin` | `{message_id}` or `{message_id: null}`; channel: owner/admin only |
| POST | `/conversations/:id/mute` | `{muted: bool}` |
| POST | `/conversations/:id/clear` | hide history before now, for me only |
| POST | `/conversations/:id/delete-chat` | hide from my list until a new message arrives |
| POST | `/conversations/:id/read` | mark read, broadcasts `read` |
| POST | `/conversations/:id/ws-ticket` | Bearer, participant only → 201 `{ticket, expires_in: 60, expires_at}`; single-use, conversation-bound, mint limit 60/min/user |
| GET | `/conversations/:id/ws?ticket=` | WebSocket upgrade (preferred); legacy `?token=<JWT>` fallback still works |

Message object: all columns (`id, conversation_id, sender_id, body, kind, reply_to_id, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, expires_at, enc, iv, post_id, duration_ms, created_at`) plus `duration` (= `duration_ms`, milliseconds) and `duration_seconds`, `post` (embedded summary for `post_share`, else null: `{id, kind, caption, media_key, media_url, media_type, created_at, author_id, author_username, author_display_name, author_avatar_url, author{id, username, display_name, avatar_url}}`; null again after the shared post is deleted, which also nulls `post_id`), `sender {id, username, display_name, avatar_url, is_bot}`, `sender_username`, `reply_to` preview `{id, sender_id, sender_username, body (excerpt; `Encrypted message` when the original is encrypted), kind, enc, iv, ciphertext (raw encrypted body when `enc=1`, else null — history only, so the client can decrypt the quote), deleted_at, created_at}` or null, and `reactions [{emoji, count, mine, user_ids}]` (`mine` relative to the requester; in WS events relative to `actor_id`). The same object shape is used in history, send responses and WS `message:new`/`message:edited`/`message:deleted` payloads, so `enc`/`iv`/`post_id`/`post`/`duration_ms` travel realtime too. Contacts carry the same safe `last_body` preview plus `last_kind`/`last_enc`.

WebSocket server events: `message:new {message}`, `message:edited {message}`, `message:deleted {conversation_id, message_id, message}`, `reaction:update {conversation_id, message_id, actor_id, reactions}`, `pin:update {conversation_id, pinned_message_id, pinned_message}`, `disappearing:update {conversation_id, disappearing_seconds, actor_id, username}`, `participants:update {conversation_id, added[], member_count}`, `bot:offline {username, display_name, system_note}`, `typing:start|stop {user_id, username}`, `presence {online: [user_id]}`, `read {user_id, read_at}`, `pong`. Client sends: `typing:start`, `typing:stop`, `ping`.

## Encryption scope / محدوده‌ی رمزنگاری

- **DM text can be end-to-end encrypted; the server stores ciphertext.** The client generates an EC P-256 keypair on-device, publishes only the public JWK (`PUT /me/public-key`), derives a shared key with the peer's published JWK (ECDH), and sends `enc: 1` messages whose `body` is base64 ciphertext with its `iv`. The server validates shape/size only — it cannot read, excerpt, search or forward these messages (previews say `Encrypted message`; `/search` only ever matches users and post captions, never message bodies; edit/forward of enc messages are rejected). Private keys never leave the device, so there is no server-side recovery: lose the device key, lose the history.
- **Media bytes are server-readable unless the client encrypts them.** Voice notes, images, files and GIFs go through `POST /media` / `media_url` as ordinary media (public-by-unguessable-key, see Security notes). Encrypting media client-side before upload is possible with the same key directory, but the current API does not do it for you.
- Metadata is not hidden: who messaged whom, when, message kind/size, reactions, pins and read state are visible to the server as before. Group/channel text uses the same enc fields mechanically, but key distribution for groups is a client problem the directory alone does not solve.

## Media / R2

- Upload keys: `users/<user_id>/<uuid>.<ext>` (avatars: `avatars/<user_id>/<uuid>.<ext>`). Serve URL is `<api-origin>/media/<key>` — no public R2 domain needed.
- The Worker uses R2 automatically when a `MEDIA` binding exists. Until R2 is enabled on the account, bytes are chunked (512 KiB) into D1 `media_chunks` with a `media_objects` registry row (`storage: 'd1'`). `GET /media/<key>` checks R2 first, then D1, so keys uploaded before the switch keep working.
- To switch: Martin enables R2 in the Cloudflare dashboard (R2 → enable; may ask for a payment method even for the free tier), bucket `dixlen-media` is created (dashboard or API once enabled), then redeploy with an `r2_bucket` binding named `MEDIA` in the upload metadata (and uncomment `r2_buckets` in wrangler.jsonc). No code or frontend change.
- Limits of the D1 fallback: 25 MB cap enforced, but D1 free tier is 5 GB total and reads/writes count against daily quotas — fine for testing, not for real media traffic. No HTTP Range support yet (video seeking will be limited).
- Upload reliability (2026-12-12): a friend's photo-reel upload failed client-side with "could not reach server". Not reproducible server-side — pre-fix production accepted 1/3/4.5/6/9 MB uploads (9 MB ≈ 8 s from the VM, byte-verified), so the 512 KiB D1 chunking itself is not the cap. The likely culprits were (a) slow D1 writes (~1 MB/s) over a phone/Iran network to workers.dev exceeding client patience, and (b) any unhandled server error returning a bare 500 **without CORS headers**, which browsers surface as a network failure. Fixes: top-level JSON+CORS error handler, `storage_failed`/`too_large` JSON errors, partial-upload cleanup, multipart accepted alongside raw, CORS preflight echoes requested headers and allows PUT, media GET pages chunks. Post-fix production: 4.5 MB and 9 MB uploads byte-verified in live-check. Remaining honest limit: upload speed is D1-bound until R2 is enabled; the frontend should show progress and not time out early.

## AI bot contacts

Seeded users `claude`, `chatgpt`, `deepseek`, `gemini`, `grok` (`is_bot=1`, no password hash, login always rejected, usernames reserved). DM-ing a bot works like any DM; sending a message stores it and returns `system_note` + `bot_offline {username}` and broadcasts a `bot:offline` WS event — never a fake reply.

**Future reply hook:** `maybeBotReply()` in `src/index.ts` is the single slot. When provider API keys exist: add the key as a Worker secret (e.g. `ANTHROPIC_API_KEY`), load recent history from D1 there, call the provider, insert the reply as a message from the bot user, broadcast `message:new`. Call it via `ctx.waitUntil(...)` so the sender's POST stays fast, and add per-user rate limits first — every reply costs real API money.

## راه‌اندازی / Setup (Martin)

1. خودت یک اکانت رایگان Cloudflare بساز: https://dash.cloudflare.com/sign-up (کارت نمی‌خواد).
2. `cd backend-cloudflare && npm install`
3. `npx wrangler login` (مرورگر باز می‌شه، خودت تأیید می‌کنی)
4. `npx wrangler d1 create dixlen` — آی‌دی چاپ‌شده رو در `wrangler.jsonc` جای `REPLACE_WITH_D1_DATABASE_ID` بذار.
5. `npm run db:migrate:remote`
6. `npx wrangler secret put JWT_SECRET` — یک رشته‌ی تصادفی بلند وارد کن (هیچ‌وقت commit نشه).
7. `npm run deploy` — آدرس `https://dixlen-api.<subdomain>.workers.dev` رو می‌گیری.
8. فرانت: `NEXT_PUBLIC_API_URL=https://dixlen-api.<subdomain>.workers.dev`
9. بعداً دامنه‌ی خودت: در داشبورد Cloudflare دامنه‌ی dixlen.com رو اضافه کن و برای Worker یک Custom Domain به اسم `api.dixlen.com` بذار؛ از ایران `workers.dev` ممکنه ناپایدار/فیلتر باشه، دامنه‌ی خودت راه درسته.

Local dev: `npm run db:migrate:local && npx wrangler dev --var JWT_SECRET:local-only` then `node scripts/live-check.mjs http://127.0.0.1:8787`.

## Free limits (Workers Free)

- Workers: 100k requests/day, 10ms CPU/invocation — همین محدودیت CPU دلیل 100k تکرار PBKDF2 به‌جای 600k پیشنهادی OWASPه؛ شمارنده برای هر کاربر ذخیره می‌شه تا بعداً ارتقا داده بشه.
- D1: 5 GB, 5M rows read/day, 100k rows written/day. (Media in D1 eats into this until R2 is on.)
- Durable Objects (SQLite-backed): 100k requests/day (incoming WS messages count 20:1), 13k GB-s/day, 5 GB storage. Hibernation API یعنی اتاق خالی هزینه‌ی duration نداره.
- R2 free tier (once enabled): 10 GB storage, 1M writes/month, 10M reads/month, no egress fees.

## Security notes

- `JWT_SECRET` فقط با `wrangler secret put`؛ در repo نیست. Redeploy via API: omit the binding to keep sessions.
- **Rate limiting (2026-12-12, migration `0008_security.sql`)**: D1 fixed-window counters (`src/ratelimit.ts`, bucket keys SHA-256-hashed, raw IPs never stored) — register 5/min per IP, login 10/min per IP+username, message send + forward 60/min per user, WS-ticket mint 60/min per user. Over limit: `429 {error:{code:"rate_limited",message,retry_after}}` with `Retry-After` + `X-RateLimit-Limit/Remaining/Reset` and CORS. Fixed windows allow up to 2x burst across a minute boundary; the limiter fails open if D1 errors (login itself needs D1 anyway). Turnstile is still worth adding before public launch. Login runs a dummy PBKDF2 hash for unknown/bot users so response timing does not enumerate usernames.
- **WebSocket tickets (2026-12-12)**: `POST /conversations/:id/ws-ticket` (Bearer, participant only) → `201 {ticket, expires_in: 60, expires_at}`; connect to `GET /conversations/:id/ws?ticket=<ticket>` within 60s. Tickets are single-use, bound to that conversation, and stored only as SHA-256 hashes. Mint a fresh ticket per connect/reconnect. Legacy `?token=<JWT>` still works as a fallback until the frontend switches — remove it once no client uses it. WS upgrades with a browser `Origin` outside `ALLOWED_ORIGINS` are rejected (403).
- **Security headers** on all API JSON, preflight and media responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox` (media PDF omits `sandbox` so the PDF viewer works), HSTS, `Cache-Control: no-store` on JSON. HTML/JS uploads are rejected (`400 bad_type`); SVG is allowed but served sandboxed + nosniff; non-inline-safe media types get `Content-Disposition: attachment`.
- JWT verification is strict (alg+typ pinned, claim shapes, max 7-day lifetime, no future iat, purpose tokens rejected) and every authenticated request re-checks the account exists and is not a bot. There is still **no revocation**: a stolen JWT works until its 7-day expiry; deleting the account is the only kill switch. PBKDF2 stays 100k iterations (Workers Free CPU cap) until paid Workers / the Rust path.
- E2E key directory has no key transparency or fingerprint verification: whoever controls an account session can replace its public key, and a malicious server could swap directory keys (classic MITM). Clients should pin/verify fingerprints out of band before trusting a key change. Media bytes are not E2E-encrypted.
- Media GET is public-by-key (unguessable UUID keys); anyone with a media URL can view it, and anyone who has seen a key can reference it in their own post/message (no ownership check — a recipient could re-upload the bytes anyway). No per-conversation media ACL yet.
- CORS فقط originهای `ALLOWED_ORIGINS` در wrangler.jsonc (media GET sends `Access-Control-Allow-Origin: *`). `ALLOWED_ORIGINS` still includes `http://localhost:3000` for dev; drop it before public launch.
- Not yet rate-limited: media uploads, post creation, reactions, follows/likes, search. Add limits there before public launch (upload spam fills D1/R2).

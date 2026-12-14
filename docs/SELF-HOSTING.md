# Self-hosting Dixlen

You can run your own Dixlen instance from this source code. This
guide describes the production-shaped setup: the Cloudflare Worker
API with D1 (`backend-cloudflare/`) and the Next.js static-export
frontend (`frontend/`). The Rust + PostgreSQL code in `backend/` is
the earlier local implementation and a possible future path; it is
not the production backend and this guide does not cover running
it as one.

A self-hosted instance is your own service. It has its own accounts,
its own database and its own operator — you. It does not connect to,
sync with, or share users with any other instance, and it must not
be presented as the official Dixlen.

## What you need

- Node.js 20 or newer.
- A Cloudflare account for the Worker, the D1 database and the
  Durable Objects (realtime chat). Media storage uses R2 when the
  `MEDIA` binding is present and falls back to chunked storage in
  D1 when it is not.
- Somewhere to serve the frontend static export (any static host),
  with HTTPS.

## Backend

```bash
cd backend-cloudflare
npm install
```

1. Create a D1 database and put its name and id in
   `wrangler.jsonc` (replace the values there; do not reuse another
   instance's database).
2. Set `ALLOWED_ORIGINS` in `wrangler.jsonc` to your frontend's
   origin.
3. Apply the migrations, locally first, then to your remote D1:

   ```bash
   npm run db:migrate:local
   npm run db:migrate:remote
   ```

   Always apply new migrations to the remote database **before**
   deploying a Worker that uses them.
4. Set your own long, random `JWT_SECRET` as a Worker secret —
   never a plain var, never committed, never shared with another
   instance:

   ```bash
   npx wrangler secret put JWT_SECRET
   ```
5. Run it locally with `npm run dev`, check it with
   `npm run typecheck` and
   `node scripts/live-check.mjs http://127.0.0.1:8787`, then deploy
   with `npm run deploy`. `GET /health` on your Worker should
   answer `{ok: true, db: "ok"}`.

## Frontend

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=https://your-worker.example npm run build:demo
```

`NEXT_PUBLIC_API_URL` is baked in at build time and must point at
your Worker, not at anyone else's. Serve the static export over
HTTPS. For local development, `npm run dev` serves the app on
http://localhost:3000.

## Operating your instance

Running the code is the easy part. As the operator you are also
responsible for:

- **Your users' data.** You can read everything the server can read
  (posts, group and channel messages, media, metadata — see
  `docs/SECURITY-ARCHITECTURE.md`). One-to-one message text is
  end-to-end encrypted and you cannot read it. Publish your own
  privacy policy that says what your instance stores, where, and
  for how long; the official instance's Privacy page describes that
  instance, not yours.
- **Moderation.** Reports land in your database; acting on them,
  handling appeals, and removing illegal content are your job.
  Publish your own rules and a contact route.
- **Backups.** Take your own database backups and test restoring
  them. Deleted data can remain in backups until they rotate out;
  say so in your privacy policy.
- **The law where you operate**, including age limits, content
  rules, data-protection duties, and any sanctions or export-control
  restrictions that apply to you or your users. This guide is not
  legal advice.
- **Secrets.** Keep `JWT_SECRET` and provider credentials out of
  git. Rotating `JWT_SECRET` invalidates existing sessions.

## License: AGPL-3.0, including section 13

Dixlen is licensed under the GNU Affero General Public License v3
(see `LICENSE`). Section 13 matters specifically for self-hosting:
if you modify Dixlen and let users interact with your modified
version over a network, you must offer those users the
corresponding source code of your modified version, prominently
and at no charge. Running an unmodified copy does not remove the
license's other obligations. The license covers the code only; it
gives you no rights to other instances' users, posts or messages,
and no right to present your instance as the official Dixlen.

# Contributing to Dixlen

Dixlen is a small open-source social community: a Next.js frontend
(static export, GitHub Pages) and a Cloudflare Worker API with D1 and
Durable Objects. Issues and pull requests are welcome. This is a small
project with no promised response time; clear, specific reports and
small, focused changes get acted on first.

By contributing, you agree your contribution is licensed under the
project's license, the GNU Affero General Public License v3
(see [LICENSE](LICENSE)), and you agree to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

**Security issues do not belong in public issues or pull requests.**
See [SECURITY.md](SECURITY.md).

## Before you start

- For anything bigger than a small fix, open an issue first and say
  what you want to change and why. It saves you building something the
  project will not merge.
- Check the honest-limits documentation before "fixing" a documented
  limit: media and group/channel messages are not end-to-end
  encrypted, DM metadata is visible to the server, and there is no
  email or OAuth. See
  [docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md).
  Changes that widen encryption coverage are welcome; changes that
  quietly weaken a stated guarantee are not.
- User-facing strings stay English-first, LTR.

## Running it locally

You need Node.js 20+.

Backend (Cloudflare Worker + local D1):

```bash
cd backend-cloudflare
npm install
npm run db:migrate:local   # apply migrations/ to the local D1
npm run dev                # wrangler dev
```

Frontend:

```bash
cd frontend
npm install
npm run dev                # http://localhost:3000
```

The frontend reaches the API at `NEXT_PUBLIC_API_URL`. Point it at your
local Worker when developing; the default is the live production API,
and you must not test destructive or load-generating changes against
production accounts.

Bring your own secrets. `JWT_SECRET` is a Worker secret
(`npx wrangler secret put JWT_SECRET`), never a var, never committed.
Never commit `.env` files, tokens, database exports, or backups —
backups contain password hashes and message content. If you run your
own instance for other people, read the operator notes in
[docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md#license-and-operator-obligations-agpl)
and do not present it as the official Dixlen.

## Checks to run before a pull request

Backend:

```bash
cd backend-cloudflare
npm run typecheck
npm test                   # node --test: auth + bot unit tests
node scripts/live-check.mjs http://127.0.0.1:8787
```

`live-check.mjs` exercises the whole API surface with throwaway
accounts and cleans up after itself. It defaults to a local target and
refuses production unless explicitly forced — **do not run it against
production**; a full run is several hundred calls against a free-tier
quota that real users share.

Frontend:

```bash
cd frontend
npm run lint
npm run build:demo         # static export, what GitHub Actions deploys
```

There is no frontend unit-test suite yet; say in your pull request how
you verified the change, ideally at a narrow mobile width as well as
desktop, since most Dixlen use is on phones.

## Database changes

- Schema changes go in a new numbered file in
  `backend-cloudflare/migrations/`; never edit a migration that has
  already been applied to production.
- Migrations must preserve existing users, conversations, and
  messages. If a table rebuild is unavoidable, say how row counts were
  verified before and after.
- For production deploys, new migrations are applied to the remote D1
  **before** deploying a Worker that uses them. Maintainers handle
  production deploys; contributors should not need production access.

## Pull requests

- Keep changes small and focused: one concern per pull request.
- Write commit messages that say what changed and why, not just what.
- Describe how you tested. "Typecheck and tests pass" plus the manual
  check you ran beats a long summary.
- Do not include secrets, generated build output, database files, or
  unrelated formatting churn.
- If your change alters a security or privacy property — token
  lifetime, hashing cost, encryption coverage, what the server can
  see, data retention — update
  [docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md) (and
  the in-app Privacy page if users are affected) in the same pull
  request, with the new numbers verified against the code.

## Reporting bugs and suggesting features

Open a GitHub issue: what you did, what you expected, what happened
instead. Screenshots help. Never post your password or recovery code —
nobody from Dixlen will ever ask for them.

## Finding a first issue
Labels: `good first issue` (small, self-contained, no production access, acceptance criteria stated), `help wanted`, `bug`, `enhancement`, `documentation`, `frontend`, `backend`, `needs discussion`. Maintainers create labels in GitHub settings and tag good first issues with clear scope.

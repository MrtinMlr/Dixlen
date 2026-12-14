# 0001 — Production database: Cloudflare D1

Status: accepted. Production runs on Cloudflare Workers + D1 +
Durable Objects (`backend-cloudflare/`). The Rust + PostgreSQL code
in `backend/` is the earlier local implementation and a possible
future self-hosted path; it is not what serves production.

## Context

Dixlen's data is a relational graph: posts join authors, reactions
and comments; groups join members; follows are edges. That argues
for a SQL database with joins, foreign keys and transactions, not a
document store where feed queries become application-side joins and
denormalized snapshots need fan-out updates. An earlier proposal
(`docs/db-choice.md`, now superseded by this record) compared
PostgreSQL with MongoDB on exactly those grounds and recommended
PostgreSQL.

The production question turned out to be operational as much as
technical: the API needed a host with no server to maintain, and
the schema is ordinary SQLite-compatible SQL.

## Decision

Production uses Cloudflare D1 (SQLite) behind a Cloudflare Worker,
with one Durable Object per conversation for realtime WebSocket
fan-out. Migrations live in `backend-cloudflare/migrations/` and are
applied to the remote D1 before deploying a Worker that uses them.

## Consequences

- No database server to patch, back up by hand, or keep online;
  availability is the provider's availability.
- Provider limits are real failure modes. On 2026-12-13 the D1
  free-tier daily row-read quota was exhausted and login failed
  until the quota reset. Queries were fixed, but the ceiling
  remains until the plan changes or the service moves.
- Media bytes are stored chunked in D1 while R2 is not enabled, so
  upload speed and database size are bound by that choice.
- D1 is a proprietary service. The schema and API are kept portable
  (plain SQL, a fetch-handler Worker, WebCrypto, zero runtime
  dependencies) so a move to the Rust + PostgreSQL backend stays
  possible, but production has never run anywhere else and that
  move is untested.
- Backups are the provider's point-in-time history plus manual
  operator exports (newest 7 kept). See
  `docs/SECURITY-ARCHITECTURE.md`.

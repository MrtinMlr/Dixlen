# DB choice — PostgreSQL (recommended) vs MongoDB

> **Superseded.** This was an early proposal, written before any
> database was wired up. Production runs on Cloudflare D1
> (SQLite); see [adr/0001-production-database-d1.md](adr/0001-production-database-d1.md).
> The PostgreSQL-vs-MongoDB reasoning below is kept as history and
> still explains why a relational database was chosen over a
> document store.

## Recommendation: PostgreSQL

A social community is a **relational graph**: feeds join posts → authors →
reactions → comments; groups join members; follows are edges between users.
Postgres handles all of that with joins, foreign keys and transactions, and
JSONB covers the flexible bits (media lists, badge criteria) without giving
up the relational core. Points and badges must never double-award — ACID
transactions make that safe. Postgres also scales far enough for an MVP and
well beyond (millions of rows) before sharding is ever a real question.

## If MongoDB is chosen instead

The same model maps to collections like this:

| Postgres table | MongoDB collection | Notes |
|---|---|---|
| `users` + `profiles` | `users` | Profile embedded as a subdocument on the same doc (bio, avatar, cover). |
| `posts` | `posts` | Author snapshot embedded (id, username, avatar) for feed reads — denormalized, so a profile change needs fan-out updates. Reactions as an embedded array (one per user, capped). |
| `comments` | `comments` | Separate collection (threads can grow long — don't embed). One-level replies via `parent_id`, same as the draft. |
| `follows` | `follows` | One doc per edge — never embed follow lists, they grow without bound. |
| `groups` | `groups` | Member count cached on the group doc. |
| `group_memberships` | `group_memberships` | Same as Postgres: one doc per (group, user, role). |
| `points_ledger` | `points_ledger` | Append-only docs; total via aggregation or a cached counter on the user doc updated transactionally. |
| `badges`, `user_badges` | `badges`, `user_badges` | Or badge ids embedded on the user doc (small and bounded). |

Trade-offs of MongoDB here: flexible schema and easy horizontal scaling, but
feed / friend-of-friend queries become application-side joins, multi-document
transactions are needed for points/badges (they exist, but are heavier than
Postgres transactions), and denormalized snapshots (author avatar on every
post) need update fan-out when a profile changes.

## Status

Proposal only. No database is wired into the API yet; the schema in
`schema-draft.sql` is a draft for discussion. Final call: **Postgres unless
there is a specific reason to pick MongoDB**.

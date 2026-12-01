#!/usr/bin/env bash
# Dixlen daily database backup — pg_dump of dixlen_dev (Postgres 16).
# Created 2026-12-01 after the VM reset twice in two days and wiped the
# whole Postgres install once (2026-12-01). The DB was rebuilt from scratch
# that day and reseeded (alice + bob, 6 sample posts) — real users/posts
# later would NOT be recoverable, so this runs daily.
#
# Usage:  bash scripts/backup-db.sh        (manual run)
#         cron: daily, quiet hour (e.g. 03:30 Asia/Tehran = 00:00 UTC)
# Output: ~/workspace/dixlen/backups/dixlen_dev-YYYYMMDD-HHMMSS.dump
#         (Postgres custom format, -Fc). Keeps the newest 7 dumps.
# Safety: dumps contain password hashes — backups/ is gitignored, never
#         commit or upload a dump to a repo. A dump on this same VM protects
#         against a Postgres reinstall / accidental delete, NOT against a
#         total VM wipe; for that, copy a dump off the VM as well.
set -eu
cd "$(dirname "$0")/.."
BACKUP_DIR="$PWD/backups"
mkdir -p "$BACKUP_DIR"
LOG="$BACKUP_DIR/backup.log"

# Read DATABASE_URL from .env without ever printing it.
DB_URL="$(grep -E '^DATABASE_URL=' .env | cut -d= -f2-)"
# postgres://user:pass@host:port/db
DB_USER="$(printf '%s' "$DB_URL" | sed -E 's#^postgres(ql)?://([^:]+):.*#\2#')"
DB_PASS="$(printf '%s' "$DB_URL" | sed -E 's#^postgres(ql)?://[^:]+:([^@]+)@.*#\2#')"
DB_HOST="$(printf '%s' "$DB_URL" | sed -E 's#^postgres(ql)?://[^:]+:[^@]+@([^:/]+).*#\2#')"
DB_PORT="$(printf '%s' "$DB_URL" | sed -E 's#^postgres(ql)?://[^:]+:[^@]+@[^:/]+:?([0-9]*)/.*#\2#')"
DB_NAME="$(printf '%s' "$DB_URL" | sed -E 's#.*/([^/?]+).*#\1#')"
DB_PORT="${DB_PORT:-5432}"

TS="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/dixlen_dev-$TS.dump"

export PGPASSWORD="$DB_PASS"
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -Fc -f "$OUT"
unset PGPASSWORD

# Integrity check: the dump must list restorable objects.
pg_restore --list "$OUT" >/dev/null

# Retention: keep the newest 7 dumps, delete older ones.
ls -t "$BACKUP_DIR"/dixlen_dev-*.dump 2>/dev/null | tail -n +8 | xargs -r rm --

SIZE="$(du -h "$OUT" | cut -f1)"
echo "$(date -Is) OK $OUT ($SIZE)" >> "$LOG"
echo "backup ok: $OUT ($SIZE)"

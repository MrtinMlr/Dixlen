# Backup workflow
- D1: export before migrations; keep newest 7 private backups outside the repo, mode 600, never commit (contains hashes/media).
- Restore: import into a fresh D1, point a staging Worker at it, verify health + login, then cut over.
- Media in D1 chunks until R2 is enabled; back up media_objects with the database.

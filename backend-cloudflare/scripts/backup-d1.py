#!/usr/bin/env python3
"""Export the production D1 database to a private local JSON backup.

Uses the custom.cloudflare registered credential directly (the
cf.py helper truncates printed output at 6000 chars, too small for
table pages) — one query per table page. Output goes to ~/workspace/dixlen/backups/
(gitignored, never commit: it contains password hashes and all
message/post content). media_chunks bytes are exported base64 so
the backup is complete while media lives in D1 (pre-R2).

Usage: python3 scripts/backup-d1.py [--out DIR]
Keeps the newest 7 backups, deletes older ones.
"""
import base64
import json
import os
import sys
import time

ACCOUNT = "f1e85d15a8cda722f5f99b283ba037ae"
DB = "608fae61-dfcc-4a99-addc-8b055a58e967"
PAGE = 200

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response  # noqa: E402
import urllib.error  # noqa: E402
import urllib.request  # noqa: E402


def query(sql):
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}"
        f"/d1/database/{DB}/query",
        data=json.dumps({"sql": sql}).encode(), method="POST",
        headers={"Content-Type": "application/json"})
    add_surrogate_to_request(req, "custom.cloudflare",
                             allowed_hosts=["api.cloudflare.com"])
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = read_json_response(resp)
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            time.sleep(5 * (attempt + 1))
    if not data.get("success"):
        raise RuntimeError(f"query failed: {sql[:60]}")
    return data["result"][0]["results"]


def main():
    out_dir = os.path.expanduser("~/workspace/dixlen/backups")
    if "--out" in sys.argv:
        out_dir = sys.argv[sys.argv.index("--out") + 1]
    os.makedirs(out_dir, exist_ok=True)
    os.chmod(out_dir, 0o700)

    tables = [r["name"] for r in query(
        "SELECT name FROM sqlite_master WHERE type='table' "
        "AND name NOT LIKE 'sqlite_%' AND name != '_cf_KV' ORDER BY name")]
    schema = query(
        "SELECT type, name, sql FROM sqlite_master "
        "WHERE sql IS NOT NULL ORDER BY type, name")

    backup = {"exported_at": int(time.time() * 1000),
              "database": DB, "schema": schema, "tables": {}}
    for table in tables:
        rows = []
        offset = 0
        # media_chunks rows are 512 KB blobs: page tiny or the API
        # answers 429 on the huge response.
        page_size = 4 if table == "media_chunks" else PAGE
        while True:
            page = query(
                f'SELECT * FROM "{table}" LIMIT {page_size} OFFSET {offset}')
            for row in page:
                for k, v in row.items():
                    if isinstance(v, list):  # blob as byte list
                        row[k] = {"__blob_b64__":
                                  base64.b64encode(bytes(v)).decode()}
            rows.extend(page)
            if len(page) < page_size:
                break
            offset += page_size
        backup["tables"][table] = rows
        print(f"{table}: {len(rows)} rows")

    stamp = time.strftime("%Y%m%d-%H%M%S")
    path = os.path.join(out_dir, f"dixlen-d1-{stamp}.json")
    with open(path, "w") as f:
        json.dump(backup, f)
    os.chmod(path, 0o600)
    print(f"wrote {path} ({os.path.getsize(path)} bytes)")

    backups = sorted(
        os.path.join(out_dir, n) for n in os.listdir(out_dir)
        if n.startswith("dixlen-d1-") and n.endswith(".json"))
    for old in backups[:-7]:
        os.remove(old)
        print(f"pruned {old}")


if __name__ == "__main__":
    main()

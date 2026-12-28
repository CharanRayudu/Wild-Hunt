#!/usr/bin/env bash
# HORSE backup (Phase 4): PostgreSQL custom-format dump + vault archive + manifest.
set -euo pipefail
OUT="${1:-backups}"; TS="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
CID="$(docker compose ps -q postgres)"
[ -n "$CID" ] || { echo "postgres not running" >&2; exit 1; }
docker exec "$CID" sh -c "pg_dump -U horse -Fc horse > /tmp/horse-$TS.dump"
docker cp "$CID:/tmp/horse-$TS.dump" "$OUT/horse-$TS.dump"
COMPLETE="incomplete_no_vault_archive"
if [ -d vault ]; then tar -czf "$OUT/vault-$TS.tgz" vault; COMPLETE="complete"; fi
printf '{"timestamp":"%s","git_commit":"%s","database_dump":"horse-%s.dump","completeness":"%s"}\n' "$TS" "$(git rev-parse HEAD)" "$TS" "$COMPLETE" > "$OUT/manifest-$TS.json"
echo "backup written: $OUT/horse-$TS.dump"

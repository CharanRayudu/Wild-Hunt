#!/usr/bin/env bash
# HORSE restore (Phase 4): defaults to a separate horse_restore database.
set -euo pipefail
DUMP="${1:?usage: restore.sh <dump-file> [target-db]}"; TARGET="${2:-horse_restore}"
CID="$(docker compose ps -q postgres)"
docker exec "$CID" sh -c "dropdb -U horse --if-exists $TARGET; createdb -U horse $TARGET"
docker cp "$DUMP" "$CID:/tmp/restore.dump"
docker exec "$CID" sh -c "pg_restore -U horse -d $TARGET /tmp/restore.dump"
echo "restore complete: $TARGET engagements=$(docker exec "$CID" psql -U horse -d "$TARGET" -t -A -c 'SELECT COUNT(*) FROM engagements')"

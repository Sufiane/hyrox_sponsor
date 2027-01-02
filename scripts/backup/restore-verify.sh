#!/usr/bin/env bash
set -euo pipefail

: "${RESTORE_ADMIN_URL:?}"
: "${BACKUP_S3_BUCKET:?}"

prefix="${BACKUP_S3_PREFIX:-hyrox/production}"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
scratch_db="restore_verify_$(date -u +%Y%m%d%H%M%S)"
workdir="$(mktemp -d)"
aws_args=()

if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
  aws_args+=(--endpoint-url "$BACKUP_S3_ENDPOINT")
fi

case "$RESTORE_ADMIN_URL" in
  *@localhost[:/]* | *@127.0.0.1[:/]* | *@postgres[:/]*) ;;
  *)
    if [ "${ALLOW_REMOTE_RESTORE:-}" != "1" ]; then
      echo "refusing_remote_restore_target (set ALLOW_REMOTE_RESTORE=1 to override)" >&2
      exit 1
    fi
    ;;
esac

scratch_url="${RESTORE_ADMIN_URL%/*}/$scratch_db"

cleanup() {
  psql "$RESTORE_ADMIN_URL" -qc "DROP DATABASE IF EXISTS \"$scratch_db\"" || true
  rm -rf "$workdir"
}
trap cleanup EXIT

key="${1:-}"

if [ -z "$key" ]; then
  key="$(aws "${aws_args[@]}" s3api list-objects-v2 --bucket "$BACKUP_S3_BUCKET" \
    --prefix "$prefix/" --query "sort_by(Contents[?ends_with(Key, '.dump')], &LastModified)[-1].Key" \
    --output text)"
fi

if [ -z "$key" ] || [ "$key" = "None" ]; then
  echo "no_backup_found under s3://$BACKUP_S3_BUCKET/$prefix/" >&2
  exit 1
fi

dump="$workdir/$(basename "$key")"
aws "${aws_args[@]}" s3 cp "s3://$BACKUP_S3_BUCKET/$key" "$dump" --only-show-errors
aws "${aws_args[@]}" s3 cp "s3://$BACKUP_S3_BUCKET/$key.sha256" "$dump.sha256" --only-show-errors
(cd "$workdir" && sha256sum --check "$(basename "$dump").sha256")

if [ -n "${BACKUP_MAX_AGE_HOURS:-}" ]; then
  modified="$(aws "${aws_args[@]}" s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$key" \
    --query LastModified --output text)"
  age_hours="$(( ( $(date -u +%s) - $(date -u -d "$modified" +%s) ) / 3600 ))"

  if [ "$age_hours" -gt "$BACKUP_MAX_AGE_HOURS" ]; then
    echo "backup_too_old: $age_hours h (> $BACKUP_MAX_AGE_HOURS h)" >&2
    exit 1
  fi
fi

psql "$RESTORE_ADMIN_URL" -qc "CREATE DATABASE \"$scratch_db\""
pg_restore --no-owner --no-acl --exit-on-error --dbname "$scratch_url" "$dump"

unfinished="$(psql "$scratch_url" -Atc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL")"

if [ "$unfinished" != "0" ]; then
  echo "unfinished_migrations: $unfinished" >&2
  exit 1
fi

repo_migrations="$(ls "$repo_root/prisma/migrations" | grep -E '^[0-9]' | LC_ALL=C sort)"
restored_migrations="$(psql "$scratch_url" -Atc "SELECT migration_name FROM _prisma_migrations" | LC_ALL=C sort)"
unknown="$(comm -13 <(echo "$repo_migrations") <(echo "$restored_migrations"))"

if [ -n "$unknown" ]; then
  echo "backup_has_migrations_unknown_to_repo: $unknown" >&2
  exit 1
fi

behind="$(comm -23 <(echo "$repo_migrations") <(echo "$restored_migrations") | wc -l | tr -d ' ')"
tables="$(psql "$scratch_url" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")"

if [ "$tables" -lt 2 ]; then
  echo "too_few_tables: $tables" >&2
  exit 1
fi

echo "restore_verified key=$key tables=$tables migrations_behind_repo=$behind"

psql "$scratch_url" -qc "ANALYZE"
psql "$scratch_url" -c "SELECT relname AS table, n_live_tup AS approx_rows FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 10"

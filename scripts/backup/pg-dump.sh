#!/usr/bin/env bash
set -euo pipefail

: "${BACKUP_DATABASE_URL:?}"
: "${BACKUP_S3_BUCKET:?}"

prefix="${BACKUP_S3_PREFIX:-hyrox/production}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

dump="$workdir/hyrox-$stamp.dump"
key="$prefix/$(date -u +%Y/%m)/hyrox-$stamp.dump"
aws_args=()

if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
  aws_args+=(--endpoint-url "$BACKUP_S3_ENDPOINT")
fi

pg_dump --format=custom --compress=6 --no-owner --no-acl \
  --dbname "$BACKUP_DATABASE_URL" --file "$dump"

pg_restore --list "$dump" >/dev/null

size="$(wc -c <"$dump" | tr -d ' ')"
min_bytes="${BACKUP_MIN_BYTES:-10_000}"
min_bytes="${min_bytes//_/}"

if [ "$size" -lt "$min_bytes" ]; then
  echo "dump_too_small: $size bytes (< $min_bytes)" >&2
  exit 1
fi

(cd "$workdir" && sha256sum "$(basename "$dump")" >"$(basename "$dump").sha256")

aws "${aws_args[@]}" s3 cp "$dump" "s3://$BACKUP_S3_BUCKET/$key" --only-show-errors
aws "${aws_args[@]}" s3 cp "$dump.sha256" "s3://$BACKUP_S3_BUCKET/$key.sha256" --only-show-errors

echo "uploaded s3://$BACKUP_S3_BUCKET/$key ($size bytes)"

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "key=$key" >>"$GITHUB_OUTPUT"
fi

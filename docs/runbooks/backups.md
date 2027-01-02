# Database backups and restore (HYR-105)

Two independent layers: Railway's volume backups (fast, same provider) and a nightly off-site `pg_dump` to S3-compatible storage (survives losing the Railway project or account). Nothing here was run against Railway or a real bucket; the scripts were exercised against local Postgres 16 and a mock S3. Railway UI details are [unverified] until the first drill.

## Targets

| | Target | How it is met |
|---|---|---|
| RPO, Railway backups | 24 h | Daily schedule |
| RPO, off-site dump | 24 h (worst case ~26 h incl. job delay) | Nightly 02:23 UTC workflow |
| RTO, in-provider restore | 1 h | Railway backup restore, then redeploy API |
| RTO, restore from off-site dump | 4 h | Provision Postgres, `pg_restore`, repoint `DATABASE_URL` |

Tighten RPO only if auction volume justifies it: a bid lost in the window is recoverable from Stripe (payment intents) but not from our data. Revisit before the first live event; hourly dumps are a one-line cron change, the cost is storage and run time.

## Layer 1: Railway Postgres backups

Railway dashboard, production environment, Postgres service, **Backups** tab.

1. Enable schedules: **daily** (plus weekly and monthly if offered).
2. Retention is set by the schedule type (Railway documents roughly 6 daily, 1 monthly-window weekly, 3 monthly); confirm on the tab and write the actual values into the table below after setup.
3. Confirm the plan includes backups; if the tab is missing or disabled, Layer 2 is the only safety net and the RTO above degrades to the off-site figure.
4. Take a manual backup before every release that ships a migration (pre-deploy checklist section 4).

Caveats: backups live on the same platform as the database; they do not cover account loss, a deleted project, or a bad credential rotation. Restoring replaces the volume state, so everything since the backup is lost.

| Recorded at setup | Value |
|---|---|
| Schedules enabled | _fill in_ |
| Daily retention | _fill in_ |
| Weekly retention | _fill in_ |

## Layer 2: off-site dump (GitHub Actions)

Workflow `.github/workflows/db-backup.yml`, nightly 02:23 UTC and on manual dispatch (Actions, `db-backup`, Run workflow).

Steps: `scripts/backup/pg-dump.sh` dumps (custom format, compressed), lists the archive as a sanity check, rejects a suspiciously small file, uploads `<prefix>/YYYY/MM/hyrox-<timestamp>.dump` plus a `.sha256`. Then `scripts/backup/restore-verify.sh` downloads the dump just uploaded (or the latest when run by hand), checks the checksum and age (2 h), restores into a throwaway Postgres service container, and asserts: no unfinished Prisma migrations, no migration unknown to this repo's `prisma/migrations`, at least 2 public tables. A green run therefore proves the dump is restorable, not just present. The restore target is refused unless it is localhost, a `postgres` service host, or `ALLOW_REMOTE_RESTORE=1`, so the script cannot be pointed at production by accident.

Requirements on the database URL: the runner is outside Railway, so use the Postgres service's **public** connection string (TCP proxy, `DATABASE_PUBLIC_URL`), not the private `DATABASE_URL`. Use a read-only role if you want least privilege (`pg_dump` needs `SELECT` on everything and `USAGE` on schemas; the default `postgres` role works).

Postgres major: `PG_MAJOR` in the workflow (client) and the `postgres:16.15` service image must be at least the Railway server's major. Bump both together when Railway upgrades.

### Retention (off-site)

Enforced by a bucket lifecycle rule, not the script (so a buggy script can never delete history):

| Age | Action |
|---|---|
| 0 to 30 days | Keep every nightly dump |
| 30 to 90 days | Keep (or transition to cheaper class) |
| > 90 days | Expire |

AWS S3: lifecycle rule on prefix `hyrox/production/` with expiration 90 days. Cloudflare R2: bucket Settings, Object lifecycle rules, delete after 90 days. Also enable bucket versioning only if you want delete protection, and then add a noncurrent-version expiry.

Bucket hygiene: private, server-side encryption at rest on, dedicated credentials scoped to this bucket with `PutObject`, `GetObject`, `ListBucket` (no delete). Dumps contain PII (athlete and bidder data); treat the bucket like production. Use a different bucket from the bib-document/result-photo bucket.

### Failure handling

The workflow fails on any step. On a failed or cancelled (timeout) step it opens (or comments on) a GitHub issue titled `db-backup failed` and posts to the optional webhook. Failures before any step runs (for example the Postgres service container never becoming healthy) cannot alert from inside the job; only the heartbeat catches them. Scheduled workflows only alert when they run and fail, so silence is not proof. Two guards:

- Set `BACKUP_HEARTBEAT_URL` to a dead-man's-switch check (healthchecks.io or similar, period 26 h, grace 2 h). It is pinged only after a verified backup; a missing ping alerts you even if the workflow never ran.
- GitHub disables scheduled workflows after 60 days without repo activity. Normal merges to `main` keep it alive; the heartbeat catches the rest.

Triage order: read the failing step; `dump_too_small` or connection errors point at the URL/secret or Railway outage; `unfinished_migrations` or `backup_has_migrations_unknown_to_repo` mean the source database is inconsistent with the code, stop and investigate before trusting any backup; `backup_too_old` means the upload silently did not land.

## Setup the owner must do

### GitHub, repo Settings, Secrets and variables, Actions

These are **repository** secrets and variables, not environment ones: the `production` environment requires reviewers, which would block an unattended scheduled run.

| Kind | Name | Value |
|---|---|---|
| Secret | `BACKUP_DATABASE_URL` | Railway production Postgres public connection string |
| Secret | `BACKUP_S3_ACCESS_KEY_ID` | Backup bucket access key |
| Secret | `BACKUP_S3_SECRET_ACCESS_KEY` | Backup bucket secret |
| Secret | `BACKUP_HEARTBEAT_URL` | Optional; dead-man's-switch ping URL |
| Secret | `BACKUP_ALERT_WEBHOOK_URL` | Optional; Slack-compatible incoming webhook |
| Variable | `BACKUP_S3_BUCKET` | Bucket name |
| Variable | `BACKUP_S3_ENDPOINT` | Empty for AWS S3; `https://<account>.r2.cloudflarestorage.com` for R2 |
| Variable | `BACKUP_S3_REGION` | AWS region, or `auto` for R2 (default `auto`) |
| Variable | `BACKUP_S3_PREFIX` | Optional; default `hyrox/production` |

### Other

1. Create the bucket (private, encrypted, separate from app uploads) and the lifecycle rule above.
2. Enable Railway Backups (Layer 1) and fill in the recorded values.
3. Create the heartbeat check (period 26 h, grace 2 h) and add its URL.
4. Repo Settings, Actions, General: workflow permissions must allow issue creation (the job requests `issues: write`; organisation policy can cap it).
5. Run `db-backup` once via Run workflow, confirm green and that an object plus `.sha256` appear in the bucket.
6. Run the drill below once before launch and record the result; then update the pre-deploy checklist section 4 from `[unverified]`.

## Restore drill checklist

Run quarterly and before launch. Never restore over production for a drill.

1. [ ] Note start time; pick the scenario (Railway backup, or off-site dump).
2. [ ] Off-site: `aws s3 ls s3://$BUCKET/hyrox/production/ --recursive | tail` and choose a dump; download it and its `.sha256`; `sha256sum --check`.
3. [ ] Start a scratch Postgres of the same major (`docker run -d -e POSTGRES_PASSWORD=pw -p 5440:5432 postgres:16.15`, or a new Railway Postgres in a throwaway environment).
4. [ ] Restore (the script needs Linux with GNU coreutils and bash 4; on macOS run it in an `ubuntu` container): `createdb` then `pg_restore --no-owner --no-acl --exit-on-error --dbname <scratch url> <file>`, or run `RESTORE_ADMIN_URL=<scratch admin url> BACKUP_S3_BUCKET=... scripts/backup/restore-verify.sh [key]`, which downloads, verifies and restores in one go (set `ALLOW_REMOTE_RESTORE=1` if the scratch host is not localhost).
5. [ ] `npx prisma migrate status` against the restored DB: up to date (or only newer repo migrations pending).
6. [ ] Spot check: latest `auctions`, `bids`, `race_entries`, `escrow_transactions` rows are as recent as the backup time; row counts are plausible against production.
7. [ ] Optional: boot the API against it (`DATABASE_URL=<scratch>`, jobs disabled: `AUCTION_SCHEDULER_ENABLED=false`, `PAYMENT_RECONCILIATION_ENABLED=false`) and hit `/ready`. Never run with live Stripe keys or enabled jobs against a restored copy.
8. [ ] Record: backup age (actual RPO), total elapsed (actual RTO), problems, fixes.
9. [ ] Tear down the scratch database.

Drill log (append a row per drill):

| Date | Scenario | Backup age | Elapsed | Result | Notes |
|---|---|---|---|---|---|
| _pending_ | | | | | |

## Real recovery

1. Stop writes: scale the API to 0 replicas (or disable the `deploy` workflow and pause the service) so new data is not written to a database you are about to replace.
2. Choose source: Railway backup if the incident is data corruption and Railway is healthy; off-site dump if the Railway project/volume is gone.
3. Railway backup: Backups tab, Restore, confirm. Off-site: provision a new Postgres service, restore as in the drill (step 4), then point the API's `DATABASE_URL` at it.
4. `prisma migrate deploy` (the API pre-deploy runs it) to apply migrations newer than the backup.
5. Redeploy API, check `/ready` and the `job_health` heartbeat. Re-enable jobs last.
6. Reconcile with Stripe for the gap window (payment-job-alerts runbook): events between backup and incident may exist in Stripe but not in the database; webhook replay from the Stripe dashboard fills most of it.
7. Write up: RPO actually lost, timeline, follow-ups.

## Not verified

- Railway Backups tab options, plan requirements, and exact retention numbers.
- That Railway's TCP proxy accepts a long `pg_dump` (45 min job limit); check dump duration at first run and the egress cost on the Railway bill.
- S3 behaviour against R2 specifically (script uses only `s3 cp`, `s3api list-objects-v2`, `head-object`); tested against a mock only.
- Issue creation and webhook alert paths in the workflow (`if: failure()`); only syntax-checked. Force one failure by setting a wrong bucket variable and running manually.
- Out of scope in HYR-105 here: connection pool sizing and the single-writer job lock (separate tickets from the same Linear issue).

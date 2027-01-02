# Hyrox Sponsor — Backend

NestJS + Prisma + PostgreSQL. See `docs/specs/2026-09-28-core-data-model-design.md`
for the data model design.

## Local development

1. Copy `.env.example` to `.env`.
2. `docker compose up -d postgres minio`
3. `npm install`
4. `npx prisma migrate deploy`
5. `npm run verify`

## Verification and git hooks

| Command | Runs |
|---|---|
| `npm run verify` | lint, lint:arch, typecheck, typecheck:workspaces, test, test:workspaces, build (fail-fast) |
| `npm run verify:fast` | same without build |
| `npm run test:integration` | Postgres concurrency tests (`*.int.spec.ts`), not part of `verify`. Needs `docker compose up -d postgres` (port 5435) or `TEST_ADMIN_DATABASE_URL` pointing at a superuser connection. Skips when Postgres is unreachable, but fails if `CI` is `true`/`1`. |
| `npm run typecheck` | `tsc` on `tsconfig.typecheck.json` (`src`, including `*.spec.ts` and `src/testing`; no emit). `web/` and `shared/` are covered by `typecheck:workspaces`. |
| `npm run typecheck:workspaces` | `npm run check --workspaces --if-present` |
| `npm run test:workspaces` | `npm test --workspaces --if-present` |

`--if-present` means a workspace without a `check` or `test` script is silently skipped. Every workspace must expose `check` and `test` scripts to be covered. Web `vite build` is not part of `verify`.

A pre-push hook runs `verify:fast` (api and shared/web checks and tests, no build). It is tracked in `.githooks/` and installed by the root `prepare` script (`git config core.hooksPath .githooks`) on `npm install` / `npm ci`. The setting is shared across worktrees and overwrites a custom `core.hooksPath`. Reinstall with `npm run prepare`.

Bypass: `git push --no-verify`.

## CI (HYR-37)

`.github/workflows/ci.yml` runs a `verify` job and an `integration` job on every pull request and on pushes to `main`. `verify` needs no database. `integration` runs `npm run test:integration` against a `postgres:16.15` service container and fails if Postgres is unreachable. `verify` steps, in order:

```bash
npm ci
npx prisma generate
npm run verify
```

Run the same commands locally to reproduce a CI failure. Mark `verify` as a required status check in branch protection for `main`.

## Deploy (HYR-104)

Pushes to `main` that pass `ci` deploy to Railway staging automatically, then to production after a GitHub environment approval (`.github/workflows/deploy.yml`). `prisma migrate deploy` runs as the API's Railway pre-deploy command (`railway.api.json`). Setup, variables and rollback: [`docs/runbooks/railway-deploy.md`](docs/runbooks/railway-deploy.md).

## Auth

Athlete email + password (argon2id), short-lived access JWT, rotating hashed refresh token. Spec: `docs/specs/2026-10-01-athlete-auth-design.md`.

| Route | Auth | Success |
|---|---|---|
| `POST /auth/signup` | none | 202 `{ status: 'verification_pending' }` (requires `adultAttested: true`; non-enumerating: same response for new and existing emails) |
| `POST /auth/verify-email` | none | 204 (uses `Cache-Control: no-store`) |
| `POST /auth/verification-email/resend` | none | 202 `{ status: 'verification_pending' }` (non-enumerating, 60 second resend cooldown) |
| `POST /auth/password-reset/request` | none (3/min/IP) | body `{ email }`; 202 `{ status: 'password_reset_requested' }` (non-enumerating, fixed 400 ms minimum latency, 60 second per-athlete cooldown, only verified non-banned athletes get a mail) |
| `POST /auth/password-reset/confirm` | none (10/min/IP) | body `{ token, newPassword }` (10 to 128 chars); 204 with `Cache-Control: no-store`; 400 `password_reset_token_invalid` (unknown, used, expired or banned owner); 400 `validation_failed`; 429 when throttled. Sets the password and revokes all refresh tokens |
| `POST /auth/login` | none | 200 `{ athlete, accessToken, refreshToken, expiresIn }` (403 `email_not_verified` until the email is verified) |
| `POST /auth/refresh` | refresh token in body | 200 `{ accessToken, refreshToken, expiresIn }` (rotates; 403 `email_not_verified` when unverified) |
| `POST /auth/logout` | refresh token in body | 204 |
| `GET /auth/me` | `Authorization: Bearer <access jwt>` | 200 `{ id, name, email, isAdult, emailVerified }` |

Env: `JWT_SECRET` (min 32 chars, the app refuses to boot otherwise), `JWT_ACCESS_TTL_SECONDS` (default 900), `REFRESH_TOKEN_TTL_SECONDS` (default 2592000), `CORS_ORIGINS` (comma-separated allowlist, default none), `DATABASE_URL` (required, postgres URL), `PORT` (default 3000), `TRUST_PROXY_HOPS` (integer 0 to 10, default 0; number of proxies between the client IP the BFF resolved and Nest, counting the BFF itself; never `true`), `WEB_BASE_URL` (URL without a trailing slash; base for email verification links), `EMAIL_VERIFICATION_TTL_SECONDS` (integer, minimum 60, default `86400`). All validated at boot.

Known tradeoffs: `trust proxy` stays off until `TRUST_PROXY_HOPS` is set, so behind a proxy the throttler keys on the proxy IP (see production notes under Web auth).

## Staff accounts (HYR-29)

Staff are a separate identity (`staff_members`, `staff_refresh_tokens`) with their own JWT secret. Accounts are managed by CLI only; there is no signup endpoint. Spec: `docs/specs/2026-10-09-staff-auth-design.md`.

```
npm run build
npm run staff -- create --email jane@example.com --name "Jane Doe" [--password "<pw>"]
npm run staff -- set-password --email jane@example.com [--password "<pw>"]
npm run staff -- deactivate --email jane@example.com
```

- `--password` is optional (10-128 characters, same rule as athlete signup). When omitted, a random password is generated and printed once; only its argon2id hash is stored.
- A password passed with `--password` stays in shell history and the process list. Accepted for local use; omit the flag on shared or production hosts.
- `set-password` and `deactivate` revoke every refresh token of that staff member and invalidate their existing access tokens.

| Route | Auth | Success |
|---|---|---|
| `POST /staff/auth/login` | none (5/min/IP) | 200 `{ staff, accessToken, refreshToken, expiresIn }` |
| `POST /staff/auth/refresh` | refresh token in body (10/min/IP) | 200 `{ accessToken, refreshToken, expiresIn }` (rotates, reuse revokes all) |
| `POST /staff/auth/logout` | refresh token in body | 204 |
| `POST /staff/auth/password-reset/request` | body `{ email }` (3/min/IP) | 202 `{ status: 'password_reset_requested' }` always (no enumeration; mail sent only to an active staff member, 60 s cooldown per account) |
| `POST /staff/auth/password-reset/confirm` | body `{ token, newPassword }` (5/min/IP) | 204 `no-store`; sets the password, invalidates earlier access tokens, revokes refresh tokens; 400 `password_reset_token_invalid` for an unknown, used, expired or inactive-staff token |
| `GET /staff/auth/me` | `Authorization: Bearer <staff access jwt>` | 200 `{ id, name, email }` |
| `POST /staff/settlements/:auctionId/fail-payment` | staff access jwt | 204 (fails a bid stuck on an unadoptable earlier charge) |
| `POST /staff/settlements/:auctionId/adopt-charge` | staff access jwt, body `{ paymentIntentId }` | 204 (adopts a verified earlier charge) |

Access token 15 min, refresh token 7 days. Staff-only controllers live under `/staff/*`, use `@UseGuards(StaffGuard)` and receive the reviewer via `@CurrentStaffId()`. Athlete and staff tokens are not interchangeable.

Env (required, validated at boot): `STAFF_JWT_SECRET` (min 32 chars, must differ from `JWT_SECRET`), `STAFF_JWT_TTL_SECONDS` (default 900), `STAFF_REFRESH_TOKEN_TTL_SECONDS` (default 604800). Existing local `.env` files need the new variables.

Env (required, validated at boot): `BIDDER_JWT_SECRET` (min 32 chars, must differ from `JWT_SECRET` and `STAFF_JWT_SECRET`), `BIDDER_TOKEN_TTL_SECONDS` (default 86400). Existing local `.env` files need the new secret.

### Bib review API (HYR-33)

All routes need `Authorization: Bearer <staff access jwt>` (missing, invalid or athlete token gives 401 `invalid_token`). Spec: `docs/specs/2026-10-10-bib-review-api-design.md`.

| Route | Body | Success |
|---|---|---|
| `GET /staff/race-entries/awaiting-review` | none | 200 `AwaitingReviewItem[]` (PENDING, oldest first, max 50) |
| `GET /staff/race-entries/:raceEntryId/verification-document-url` | none | 200 `{ url, expiresAt, documentKey }` (300 second signed URL, `Cache-Control: no-store`) |
| `POST /staff/race-entries/:raceEntryId/verification/approve` | `{ reviewedDocumentKey }` | 204 |
| `POST /staff/race-entries/:raceEntryId/verification/reject` | `{ reviewedDocumentKey, reason }` (reason 1 to 500 chars, trimmed) | 204 |

`reviewedDocumentKey` is the `documentKey` the reviewer saw; a changed document gives 409. The reviewing staff id comes from the token and is stored in `verified_by`.

Errors: 400 `validation_failed`, `document_key_invalid`, `rejection_reason_required`; 404 `race_entry_not_found`, `verification_document_not_found`; 409 `verification_not_pending`, `verification_document_changed`.

## Hand-written SQL and `prisma migrate dev`

The migrations hand-write objects Prisma cannot express in `schema.prisma`: the
`floor_price_cents >= 1000` CHECK constraint, the partial unique index
`bid_one_leading_per_auction`, and the `athletes_adult_attestation_consistent` CHECK. `prisma migrate dev` may propose dropping them.
Review generated SQL and remove any such `DROP` statements.

Sanity check before committing schema changes (uses a scratch shadow database, never the dev DB):

```sh
docker compose exec postgres psql -U hyrox -d postgres -c "CREATE DATABASE shadow_check"
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://hyrox:hyrox@localhost:5435/shadow_check?schema=public" --script
docker compose exec postgres psql -U hyrox -d postgres -c "DROP DATABASE shadow_check"
```

Expected output: `-- This is an empty migration.` Observed on the current schema: no
`DROP INDEX` for `bid_one_leading_per_auction` and no CHECK removal. Any `DROP` in the output
is a regression to investigate.

## API

- `POST /athletes/:athleteId/race-entries` logs a race. Body: `name`, `date` (ISO datetime with offset), `timezone` (IANA), `location`, `division` (`SINGLE_OPEN_MEN`, ... see `src/races/race-division.ts`). Creates or reuses the `Race` (matched on normalized name, start instant, timezone) and a `PENDING` entry; returns 201. Errors: 400 (`validation_failed` for any body field, `iana_timezone_invalid`, `athlete_id_invalid`), 403 `athlete_banned`, 404 `athlete_not_found`, 409 `race_entry_date_conflict`. The athlete id in the path is a stand-in until auth (HYR-3) supplies it.

## Verification documents

Athletes upload a bib or confirmation document (JPEG, PNG, WebP or PDF, up to 10 MiB) for a race entry. Objects go to a private S3-compatible bucket; only the object key is stored on `RaceEntry`.

- Env vars: `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, and `STORAGE_ENDPOINT` (set for MinIO, omit for AWS S3). See `.env.example`.
- Local dev: create the bucket `hyrox-verification-docs` once in the MinIO console at http://localhost:9006 (login `hyrox` / `hyrox-secret`).
- Browser direct uploads (HYR-13 sponsorship proofs) POST to the bucket from the web origin: configure bucket CORS to allow that origin with method `POST`, header `*`, and expose header `ETag`. The presigned POST policy enforces size range and content type.
- Endpoints (both need a HYR-3 bearer token and own the entry):
  - `POST /race-entries/:raceEntryId/verification-document` multipart with `document` (file) and `bibNumber` (1 to 20 chars); 201 `{ raceEntryId, verificationStatus: 'PENDING', submittedAt }`. Errors: 400 `document_missing`, `document_too_large`, `document_type_unsupported`, `validation_failed`; 401 `invalid_token`; 403 `athlete_banned`; 404 `race_entry_not_found`; 409 `race_entry_already_verified`, `race_already_started`, `verification_state_changed`.
  - `GET /race-entries/:raceEntryId/verification` returns the status view (never the document key).
- Migrations: the HYR-6 migration hand-writes one rename (`verification_document_url` to `verification_document_key`); run the shadow-database check above and expect an empty migration.
- HYR-8 gate contract: call `RaceEntryService.assertVerified(raceEntryId)` (throws 404 `race_entry_not_found` / 409 `race_entry_not_verified`) or `isVerifiedById` before creating or opening an auction. There is no DB trigger, so HYR-8's due-auctions query MUST filter `verificationStatus: 'VERIFIED'`.
- Staff review API is HYR-33 (see below); staff auth is HYR-29.

## Race results (HYR-21)

Athletes self-report a finish time with a clock photo and an optional proof link; staff review each result; the public sees PENDING and VERIFIED results of verified-bib entries, ranking VERIFIED times only. Spec: `docs/specs/2026-10-10-public-race-results-design.md`.

| Route | Auth | Notes |
|---|---|---|
| `PUT /race-entries/:raceEntryId/result` | athlete | multipart `photo`, `finishTimeSeconds` (1800-21600), `proofUrl?`; 10/min; any edit resets to PENDING; omitting `photo` on edit keeps the old one |
| `GET /race-entries/:raceEntryId/result` | athlete | own result, `publicVisible`, rejection reason |
| `GET /race-entries` | athlete | own entries (cap 50) with bib and result status |
| `GET /staff/race-results` | staff | PENDING queue, oldest first, cap 50 |
| `GET /staff/race-results/:raceResultId` | staff | detail with 5-minute signed photo URL, `no-store` |
| `POST /staff/race-results/:raceResultId/approve` | staff | body `{ submittedAt }`, 204 |
| `POST /staff/race-results/:raceResultId/reject` | staff | body `{ submittedAt, reason }`, 204 |
| `GET /public/races` | none | `limit`, `cursor`; races with a public result |
| `GET /public/races/:raceId` | none | divisions with counts |
| `GET /public/races/:raceId/results` | none | `division` required, `limit` (max 100), `offset` (max 10000) |
| `GET /public/athletes/:athleteId` | none | public profile; each `entries[]` item has `zones`: `null` for races not in the future, else nine `{ zone, state, auctionId }` items in `ZONE_ORDER` (`state` is `available`, `held` or `sponsored`, derived from the zone auction; `auctionId` is the zone auction id or `null`; no amounts, bids or bidder data) |
| `GET /public/auctions` | none | `raceId`, `athleteId`, `zone`, `status` (`open`, `scheduled`, `closed`; default open + scheduled), `limit` (max 50), `cursor`; items sorted by `closeAt` (closed newest first), throttled 45/min, `Cache-Control: public, max-age=10`; returns `{ items, nextCursor, serverNow }` |
| `GET /public/auctions/:auctionId` | none | auction summary plus masked bid history (`Bidder #N`, newest 50, `bidsTruncated`) and `serverNow`; 404 `auction_not_found`; throttled 60/min, `Cache-Control: no-store` |

Public routes send `Cache-Control: public, max-age=60` and never expose photo, proof link, ids, email or bib. Error codes: `race_entry_not_found`, `athlete_banned`, `race_not_finished`, `proof_photo_missing`, `proof_photo_too_large`, `proof_photo_type_unsupported`, `finish_time_out_of_range`, `seconds_invalid`, `proof_url_invalid`, `proof_url_host_not_allowed`, `result_state_changed`, `race_result_not_found`, `result_not_pending`, `result_changed`, `rejection_reason_required`, `race_not_found`, `cursor_invalid`, `auction_not_found`, `auction_status_invalid`.

Env: `RESULT_PROOF_URL_HOSTS` (comma-separated exact hosts allowed in proof links, default empty meaning every link is refused; fill before launch).

## Auction scheduling (HYR-8)

An in-process job (`AuctionSchedulerTask`, every 60 s) drives the auction lifecycle: it creates the nine `SCHEDULED` zone auctions for each `VERIFIED` race entry, opens them at race-local midnight of day -12, and closes them at race-local midnight of day -5. Closing marks the leading bid `WON` (others `LOST`) and sets `outcome PAYMENT_PENDING`, or sets `outcome NO_SALE` when there is no leading bid. In the same tick a settlement step (HYR-12) collects the winning bid: it captures the bid-time hold, or, if the hold is no longer capturable, releases it and charges the saved card off-session. Success writes a `CAPTURED` escrow row and moves the auction to `AWAITING_PROOF` with `proofDeadlineAt` = race start + 48 h. A decline, authentication request, unusable or missing card fails the winning bid (`PAYMENT_FAILED`) and hands over to the next runner-up (HYR-69): the highest `LOST` bid with fallback consent from a bidder with a saved card who has not already failed and whose latest bid on that auction also carries consent. That bid becomes `WON` and the auction stays `PAYMENT_PENDING` for the next tick. With no such bid, after 3 payers, or once the race has started, the auction moves to `PAYMENT_FAILED` (terminal). Transient Stripe or database errors leave it `PAYMENT_PENDING` under a 5-minute lease (`settlement_claimed_at`, `settlement_attempts`) and it is retried after the lease lapses. Losing bids whose hold was never released are released at the same time. A retry of a fresh charge first lists the customer's close charges for the bid and reuses the result, so a lost response older than Stripe's idempotency window cannot charge twice. A `processing` charge keeps the auction `PAYMENT_PENDING`. An earlier charge that cannot be reused (other amount, refunded, disputed, unexpected status) also stays pending and logs `settlement_earlier_charge_unadoptable` for staff. Finding more than one unrefunded succeeded close charge for a bid logs `payment_reconciliation_duplicate_charge` with every intent id; nothing is refunded automatically. A restricted Stripe key needs PaymentIntent and Charge read for this lookup.

All writes are idempotent compare-and-set, so several instances can tick at once.

In the same tick a payout step (HYR-14) pays out `PROOF_APPROVED` auctions: it transfers the net winning bid (gross minus 15% commission, $5 minimum) to the athlete's Stripe Connect account via a deterministic-idempotency Stripe Transfer, writes `commission_cents` and `stripe_transfer_id`, increments `lifetime_sponsorship_cents` by the gross amount, moves the auction to `COMPLETED`, and emails the athlete a `payout_sent_athlete` notice. Before creating the Transfer, payout reads the close charge from Stripe and skips it (logging `payout_blocked_charge_refunded` or `payout_blocked_charge_disputed`, auction stays `PROOF_APPROVED`) if it was refunded or has an open, lost or unrecognized dispute; a won dispute does not block. Athletes who have not verified their email or finished Connect onboarding are never selected (no lease write, no Stripe call); once eligible, the next tick pays them out automatically. A blocked or failed payout stays `PROOF_APPROVED` under a 5-minute lease (`payout_claimed_at`, `payout_attempts`) and is retried after the lease lapses; on later attempts an existing transfer is reused instead of creating a duplicate.

Monitoring (HYR-25): alert on `PAYMENT_PENDING` auctions closed more than 1 h ago, on `settlement_attempts >= 3`, and on `Auction <id> settlement deferred` error logs. Also alert on `outcome = 'PROOF_APPROVED'` with `updatedAt` more than 24 h old, on `payout_attempts >= 3`, and on `Auction <id> payout deferred` / `payout blocked` error logs. The tick log line includes `paid`, `paymentFailed`, `settlementDeferred`, `paidOut` and `payoutDeferred`.

In the same tick an expiry step (HYR-15) handles `AWAITING_PROOF` auctions: it reminds the athlete once 12 h before `proofDeadlineAt` (`proof_deadline_reminder_athlete`, claimed via `proof_reminder_sent_at`), and past the deadline with no accepted proof it refunds the bidder through a partial Stripe refund (idempotency key `trial-refund:<pi>`, fee `min(gross, round(2.9% * gross) + 30c)` retained), writes `FORFEITED_FEE` + `processingFeeCents` + one `REFUNDED` escrow row + one `Strike` (`proof_missed_deadline`), and emails both parties (`proof_expired_refund_bidder` / `proof_expired_refund_athlete`). `PENDING` proofs are never expired. A staff rejection extends the deadline by 24 h from the review time (never shorter, `PROOF_REJECTION_GRACE_HOURS`), so the athlete can resubmit. Transient errors leave the auction `AWAITING_PROOF` under a 5-minute lease (`expiry_claimed_at`, `expiry_attempts`) and it is retried after the lease lapses. `GET /athlete/proofs` includes `FORFEITED_FEE` auctions with `outcome`, `processingFeeCents` and `refundCents`.

Monitoring (HYR-25): alert on `expiry_attempts >= 3`, on `Auction <id> expiry deferred` error logs, and on `AWAITING_PROOF` auctions past the deadline with a `PENDING` proof (refund blocked). The tick log line also includes `remindersSent`, `forfeited` and `expiryDeferred`.

- Set `AUCTION_SCHEDULER_ENABLED=false` on replicas or local workspaces that should not tick (default `true`). If it is disabled everywhere, auctions silently stall; each tick that changes something logs its counts.
- Set `JOB_MONITOR_ENABLED=false` to silence the job monitor on a replica (default `true`, independent of `AUCTION_SCHEDULER_ENABLED`).
- Alert routing (HYR-103, `docs/runbooks/alerting.md`): set `ALERT_WEBHOOK_URL` to a Slack-compatible incoming webhook to receive job-monitor signals and chargeback alerts (unset = log only). `ALERT_MIN_SEVERITY` (`warn` default, or `error`), `ALERT_COOLDOWN_MINUTES` (reminder interval, default 60), `ALERT_WEBHOOK_TIMEOUT_MILLIS` (default 5000). State is in memory per instance, so set `JOB_MONITOR_ENABLED=false` on replicas.
- Set `TOKEN_PURGE_ENABLED=false` to stop the daily expired refresh token purge on a replica (default `true`).
- Spec: `docs/specs/2026-10-09-auction-scheduling-design.md`.

### Monitoring (HYR-25)

Pre-deploy config checklist: [`docs/runbooks/pre-deploy-checklist.md`](docs/runbooks/pre-deploy-checklist.md).

A job monitor (`src/job-health/`) probes the database every 5 min and logs `job_alert code=<signal> ...` per breached signal plus a `job_health` heartbeat each run. Signal catalog, existing log lines, first responses and suggested alert rules: [`docs/runbooks/payment-job-alerts.md`](docs/runbooks/payment-job-alerts.md). Spec: `docs/specs/2026-12-12-hyr-25-job-monitoring-design.md`.

## Bidding (HYR-40, HYR-11)

`POST /auctions/:auctionId/bids` places a bid. The bidder is identified by the bidder token only (guest checkout, no account).

- Header `X-Bidder-Token`: required. The token comes from `POST /bidders/setup-intents` and must carry the bidder's current token version.
- The bidder must have a saved card (`default_payment_method_id` and `stripe_customer_id` set).
- Body: `{ "amountCents": integer >= 1 }`. Amounts are integer cents. Unknown fields are rejected with `400 validation_failed`, including `email` (removed in HYR-11) and `bidderId`.
- Hold: every accepted bid holds its full amount on the saved card (manual-capture PaymentIntent, `off_session`, card only), authorized before the bid transaction and recorded as an `AUTHORIZED` escrow row with `capture_before`. Rules are checked once without the lock before any Stripe call, then again under the lock. If the locked place fails, the new hold is canceled and the original error returned.
- Outbid: after the new bid commits, the previous leader's hold is canceled and a `VOIDED` row is written. A failed release does not fail the bid (still `201`).
- Holds are captured at close by HYR-12.
- `201` response: `bidId`, `auctionId`, `amountCents`, `status` (always `LEADING`), `placedAt`, `closeAt`, `minimumNextBidCents`. It never carries bidder identity.
- Errors, as `{ statusCode, message: <code>, error }`:

| Status | Code |
|---|---|
| 400 | `validation_failed`, `auction_id_invalid`, `bid_below_minimum`, `bid_above_maximum` |
| 401 | `bidder_token_required` (missing, malformed, expired, unknown bidder, or stale version) |
| 402 | `card_declined` (the hold was declined; the decline code is logged, never returned) |
| 403 | `card_required` (no saved card, no Stripe customer, or Stripe cannot use the saved card), `self_bid_not_allowed` (the token bidder's email is the athlete email; the ticket text called it `cannot_bid_on_own_auction`) |
| 404 | `auction_not_found` |
| 409 | `auction_not_open` (not open, closed, or seller banned), `already_leading` |
| 422 | `stripe_request_rejected` (Stripe rejected the hold request for a reason other than the card) |
| 429 | throttled |
| 502 | `stripe_unavailable`, `stripe_misconfigured` |

- Throttle: 10 requests per minute per client IP, counting rejected requests, in-memory per instance (effective limit is 10 x instance count). The IP is correct only when `TRUST_PROXY_HOPS` matches the topology; at 0 behind a proxy all bidders share the proxy's bucket.
- Orphan holds: a failed compensating cancel or outbid release is logged at `error` (grep `was not canceled`, `was not released`), as is a hold authorization that threw (grep `Hold authorization failed`, with the attempt id from PaymentIntent metadata). If the transaction errors after the bid was written, the bid row is checked. If it exists, the bid stands: `201`, previous hold released, logged at `warn`. If it is absent, the hold is canceled. If the check fails, the hold is kept and the previous one not released (logged at `error`). The hourly reconciliation sweep cancels them.
- No public exposure yet: saving a card bumps the token version, so the card owner's own token goes stale and nobody with a saved card can bid until the post-card-save token reissue ships (HYR-64, spec D2).
- Specs: `docs/specs/2026-10-19-hyr-40-bid-placement-endpoint-design.md`, `docs/specs/2026-11-27-hyr-11-bid-authorization-hold-design.md`. Manual concurrency checks: `docs/qa/hyr-40-bid-concurrency-checklist.md`.

## Payment reconciliation (HYR-71, HYR-73)

`PaymentReconciliationTask` runs at minute 17 of every hour (`17 * * * *`). It lists PaymentIntents created 8 days to 15 minutes ago and runs each through one decision against the escrow ledger and the bid.

- Automatic: cancels a superseded hold (bid `OUTBID`, `LOST`, `PAYMENT_FAILED`, `WITHDRAWN`, or already paid on another intent), cancels an orphan hold with no escrow row whose auction and bidder exist in this database, and writes the missing `VOIDED` row for a hold Stripe already canceled.
- Never automatic: refunds, charges, captures, outcome or bid status changes. These are logged for staff with a stable code: `payment_reconciliation_stray_charge`, `payment_reconciliation_duplicate_charge`, `payment_reconciliation_processing_stray`, `payment_reconciliation_ledger_mismatch` (all `error`), `payment_reconciliation_unknown_hold`, `payment_reconciliation_unknown_charge` (`warn`, ownership unknown, hold left untouched).
- Every run logs `Payment reconciliation: scanned=... canceled=... released=... voided=... flagged=... failed=...`, also when nothing changed. A stray charge is reported on every run while it stays inside the 8-day window and unrefunded.
- Set `PAYMENT_RECONCILIATION_ENABLED=false` to stop it (default `true`). Like the auction tick, it runs on every instance; the cancels are idempotent.
- First run after deploy: it scans up to 8 days of history, so every existing stray, unknown or orphan intent is logged at once, including test-mode leftovers if live and test ever shared a database. Read the first run's totals and codes before leaving it unattended in live. A restricted Stripe key needs PaymentIntent and Charge read.
- Specs: `docs/specs/2026-12-07-hyr-71-payment-reconciliation-design.md`, `docs/specs/2026-12-11-hyr-73-payment-reconciliation-sweep-design.md`.

## Bidder payment setup (HYR-59)

`POST /bidders/setup-intents` starts card setup for a guest bidder. Public and unauthenticated: the caller sends an unverified email. It finds or creates the bidder, lazily creates the Stripe customer, creates a setup intent and returns a signed bidder token.

- Body: `{ "email": string }`. Unknown fields are rejected with `400 validation_failed`.
- Header `X-Bidder-Token`: required only when the email already has a saved card. The token must belong to that bidder and carry the bidder's current token version; a token issued before the card was saved no longer works.
- `201` response: `{ clientSecret, bidderToken, bidderTokenExpiresAt }` (ISO), with `Cache-Control: no-store`. It does not return the bidder id as a response field (the token's `sub` claim is the bidder id), nor the Stripe customer id or card data.
- Errors, as `{ statusCode, message: <code>, error }`:

| Status | Code |
|---|---|
| 400 | `validation_failed`, `email_invalid` |
| 401 | `bidder_token_required` (missing, malformed, expired, wrong bidder, or stale version) |
| 404 | `bidder_not_found` |
| 409 | `bidder_stripe_customer_conflict` |
| 422 | `stripe_request_rejected` |
| 429 | throttled |
| 502 | `stripe_unavailable`, `stripe_misconfigured` |

- Throttle: 10 requests per minute per client IP, in-memory per instance, same caveats as bidding (`TRUST_PROXY_HOPS` must match the topology).
- Env: `BIDDER_JWT_SECRET` (required, min 32 chars, must differ from `JWT_SECRET` and `STAFF_JWT_SECRET`) and `BIDDER_TOKEN_TTL_SECONDS` (default 86400).
- Token version: `bidders.token_version` is bumped when a card is saved (HYR-60 writes the card columns and the bump in one UPDATE).
- Bids require this token (HYR-11). The token issued with the setup intent is stale once the card is saved; the client exchanges it for a current one via [Bidder token reissue (HYR-64)](#bidder-token-reissue-hyr-64). A token lost entirely still locks an email that has a card until HYR-62.
- Known leak: `401 bidder_token_required` reveals that the email has a saved card; the throttle limits probing.
- Spec: `docs/specs/2026-11-15-hyr-59-bidder-payment-setup-design.md`.

## Bidder card sync (HYR-60)

Platform webhook `setup_intent.succeeded` saves the bidder's card. Connect-channel deliveries are ignored, as are setup intents that are not card-only or have no plain string `customer` and `payment_method`. Stripe CLI and subscription steps: [`docs/runbooks/stripe-connect-setup.md`](docs/runbooks/stripe-connect-setup.md).

- The bidder is resolved by Stripe customer id. The payment method is retrieved from Stripe, and its owning customer must match the event's customer, otherwise nothing is written and an error is logged.
- First card wins: the write sets `default_payment_method_id`, `card_brand`, `card_last4` and bumps `token_version` in one UPDATE guarded by `default_payment_method_id IS NULL`. The DB trigger from the previous PR (#40) is a backstop that enforces the bump for any other writer. A second card is ignored and logged.
- A malformed customer id returned by Stripe maps to `stripe_unavailable` and is retried.
- Malformed ids are acknowledged and logged at error. Only a failure inside the sync (for example Stripe unavailable) fails the webhook, so the claim is released and Stripe retries.

| Outcome | Meaning |
|---|---|
| `saved` | first card stored, token version bumped |
| `already_saved` | same payment method already stored (replay) |
| `ignored_existing_card` | bidder already has a different card |
| `unknown_customer` | no bidder has that customer id |
| `invalid_card_data` | Stripe returned unusable brand or last4 |
| `customer_mismatch` | payment method does not belong to the event's customer |

- Follow-ups: replace card, `payment_method.detached`.
- Spec: `docs/specs/2026-11-16-hyr-60-setup-intent-succeeded-sync-design.md`.

## Bidder token reissue (HYR-64)

`POST /bidders/tokens` exchanges the bidder token issued by `POST /bidders/setup-intents` for one carrying the bidder's current token version, after the card is saved. Proof of ownership is the setup intent's client secret.

- Header `X-Bidder-Token`: required. The old token: signature, audience, issuer and expiry must verify and `sub` is the bidder. Upgrade-only: a reissued token cannot be exchanged again (version check is the last step, see below).
- Body: `{ "setupIntentClientSecret": string }`, shape `seti_<id>_secret_<secret>`, max 255 chars. Unknown fields are rejected with `400 validation_failed`.
- `201` response: `{ bidderToken, bidderTokenExpiresAt }` (ISO), with `Cache-Control: no-store`.
- Checks, in order: token, secret shape, bidder has a Stripe customer, the intent retrieved from Stripe has that exact client secret (constant-time compare), belongs to that customer, is card-only and `succeeded`, then the saved card equals the intent's payment method, then the presented token's version is strictly lower than the bidder's `token_version` (read after any inline sync, since both are 0 before it). If the `setup_intent.succeeded` webhook has not landed yet, the card is synced inline (same first-card-wins write as HYR-60, so the version bump happens once).
- Errors, as `{ statusCode, message: <code>, error }`:

| Status | Code |
|---|---|
| 400 | `validation_failed` |
| 401 | `bidder_token_required` (bad/expired/missing token, unknown bidder or no Stripe customer, version not lower than current, unknown or foreign setup intent, secret mismatch, not card-only, different card saved) |
| 409 | `setup_intent_not_succeeded` (retry later), `card_not_saved` (inline sync could not store the card) |
| 429 | throttled |
| 502 | `stripe_unavailable`, `stripe_misconfigured` |

- Throttle: 10 requests per minute per client IP, in-memory per instance, same caveats as setup intents.
- Replay: not single-use. The same old token and secret can be exchanged again until the old token expires (`BIDDER_TOKEN_TTL_SECONDS`) or the saved card changes, so a client can retry after a lost response.
- Spec: `docs/specs/2026-11-28-hyr-64-bidder-token-reissue-design.md`.

## Bidder recovery request (HYR-62)

`POST /bidders/recovery-requests` emails a single-use sign-in link to a bidder who already saved a card, so they can get a bidder token on a new device.

- Body: `{ "email": string }`. Unknown fields or a malformed email are rejected with `400 validation_failed`.
- Response: always `202 { "status": "recovery_pending" }` with `Cache-Control: no-store`, whether or not the email matches a bidder, so the endpoint does not reveal which emails exist. The body and the raw token are never logged.
- A link is issued only when the bidder exists and has a saved card, the last token is at least 60 seconds old, and fewer than 5 tokens were created in the last hour. Otherwise nothing is issued or sent. Issuing a token supersedes any unused earlier one.
- Only the SHA-256 hash of the token is stored. The email is sent without delaying the response; a send failure is logged as a warning without the token or address.
- Link: `${WEB_BASE_URL}/bidder/recover?token=<raw>`. `WEB_BASE_URL` must be set in production.
- Env: `BIDDER_RECOVERY_TTL_SECONDS` (integer, minimum 60, default `900`): how long a link stays valid.
- Throttle: 5 requests per minute per client IP, in-memory per instance.
- Spec: `docs/specs/2026-12-12-hyr-62-bidder-token-recovery-design.md`.

## Bidder portal (HYR-124)

Token-scoped read endpoints for guest bidders. Both need the `X-Bidder-Token` header (same JWT as bidding and disputes), respond with `Cache-Control: no-store`, and fail with `401 bidder_token_required` for a missing, invalid, expired or stale token.

- `GET /bidders/me/bids`: one row per auction the bidder bid on (withdrawn bids ignored), newest `closeAt` first, capped at 100 (`truncated: true` beyond that). Each row carries the standing (`leading | pending_result | outbid | won | lost | refunded | payment_failed`) derived from the bidder's highest bid, plus `proofState` and `disputeState` when the bidder won. Throttle: 30 requests per minute.
- `GET /bidders/me/auctions/:auctionId`: result detail with the bidder's own bids (max 20), proof status (`none | pending | approved | rejected`), the latest dispute state and `canRaiseDispute`. Proof and dispute data appear only for the winner. `404 auction_not_found` when the bidder has no bid on the auction (also for unknown ids). `canRaiseDispute` is true only for the winner when the outcome is `PROOF_APPROVED`, the proof is approved and no dispute is open or in arbitration. This is stricter than `POST /auctions/:auctionId/disputes`, which also accepts `AWAITING_PROOF`. Throttle: 60 requests per minute.
- Never exposed: rejection reasons, dispute reason text, resolution notes, media keys, payment or fee fields, other bidders. Shared JSON types: `shared/src/bidder-portal.ts`.
- Spec: `docs/specs/2026-12-29-hyr-124-bidder-portal-design.md`.

## Stripe (HYR-1)

Stripe Connect platform setup (Express connected accounts, US). Dashboard and webhook configuration: [`docs/runbooks/stripe-connect-setup.md`](docs/runbooks/stripe-connect-setup.md). Spec: `docs/specs/2026-10-31-hyr-1-stripe-connect-setup-design.md`.

All five are required; the app refuses to boot (`env_invalid`) if any is missing or malformed. See `.env.example`.

| Variable | Format |
|---|---|
| `STRIPE_MODE` | `test` or `live`; required. Must match the `STRIPE_SECRET_KEY` prefix (`sk_test_`/`rk_test_` vs `sk_live_`/`rk_live_`) or boot fails with `env_invalid`. Webhook events whose `livemode` disagrees are dropped with a warning |
| `STRIPE_SECRET_KEY` | `sk_...` or restricted `rk_...` |
| `STRIPE_PLATFORM_WEBHOOK_SECRET` | `whsec_...` from the Platform endpoint |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | `whsec_...` from the Connect endpoint; must differ from the platform one |
| `STRIPE_CONNECT_RETURN_URL` | URL the athlete lands on after onboarding |
| `STRIPE_CONNECT_REFRESH_URL` | URL used when an onboarding link expired or was already used |

### Payouts page (HYR-50)

The web app serves the athlete payouts page at `/account/payouts`. Set `STRIPE_CONNECT_RETURN_URL` to `<web origin>/account/payouts?return=1` (the page polls the status up to 5 times, 2 s apart, until `READY`) and `STRIPE_CONNECT_REFRESH_URL` to `<web origin>/account/payouts?refresh=1` (the page requests a fresh onboarding link and redirects to Stripe). No new web env is needed; the page uses `VITE_API_BASE_URL`.

### Connect onboarding (HYR-48)

Athlete-only routes (JWT). The Stripe account is created lazily on the first link request and stored with a compare-and-set; if two requests race, the stored id wins and the extra Stripe account is orphaned (the gateway idempotency key `connect-account:<athleteId>` prevents this in practice, but only for about 24h).

| Route | Success | Notes |
|---|---|---|
| `POST /athletes/me/connect/onboarding-link` | 201 `{ url, expiresAt }` | 5/min; `READY` athletes still get a link; errors `athlete_not_found` (404), `athlete_banned` (403), `athlete_not_adult` (403), `email_not_verified` (403), `connect_account_conflict` (409), `stripe_unavailable` (502) |
| `GET /athletes/me/connect/status` | 200 `{ status, requirementsDue }` | `status` is `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED` or `READY`; `requirementsDue` is `string[] \| null` (Stripe requirement keys from the last `account.updated` sync; `null` = never synced, `[]` = nothing due); reads the database only, never calls Stripe; `athlete_not_found` (404) |
| `GET /athletes/me/connect/holds` | 200 `{ payoutStatus, holds }` | `payoutStatus` is the same value as `connect/status`; `holds` is `[]` when `READY`, otherwise one `{ kind, raceEntryId, raceName, raceDate, auctionCount, since, deadlineAt }` per race entry and `kind` (`AWAITING_OPEN`: scheduled auctions held by the payout gate, `deadlineAt` is the earliest close; `AWAITING_PAYOUT`: proof-approved auctions blocked from payout, `deadlineAt` is `null`); derived on read, no Stripe call; `athlete_not_found` (404) |

### Stripe events handled (HYR-49)

Handlers register themselves in `StripeEventHandlerRegistry` (exported by `StripeModule`) on module init; unhandled types are recorded and acknowledged.

| Event | Channel | Handler | Effect |
|---|---|---|---|
| `account.updated` | Connect | `ConnectAccountUpdatedHandler` | Looks up the athlete by `event.account`, retrieves the account from Stripe, and stores `stripeConnectDetailsSubmitted`, `stripeConnectPayoutsEnabled`, `stripeConnectRequirementsDue` and `stripeConnectSyncedAt`. Unknown account: warn and 200. Retrieve failure: 500, claim released, Stripe retries. Writes only when the stored sync time is null or older than the time this delivery started, so concurrent or out-of-order deliveries cannot overwrite newer state. |
| `payment_intent.succeeded` | Platform | `PaymentIntentHandler` | Retrieves the intent from Stripe and runs the reconciliation decision (same as the hourly sweep): records an unrecorded capture or `VOIDED` hold, or flags a mismatch. Malformed id: log and 200. Reconcile failure: 500, claim released, Stripe retries. |
| `payment_intent.canceled` | Platform | `PaymentIntentHandler` | Same as `payment_intent.succeeded`; records `VOIDED` for an expired or dashboard-canceled hold. Bids and auctions are not changed. |
| `payment_intent.payment_failed` | Platform | `PaymentIntentHandler` | Logs a warning only; declines are handled synchronously by their caller. |

## Email (HYR-14)

Outbound mail goes through the `Notifier` port (`src/notifications/`). `MAIL_PROVIDER=log` (default) uses `LoggingNotifierAdapter` (logs kind and masked recipient, never the full address). `MAIL_PROVIDER=resend` uses `ResendNotifierAdapter`, which POSTs to `https://api.resend.com/emails` with `Authorization: Bearer <key>`, `Idempotency-Key` and a 10 s timeout, and throws `mail_send_failed` on a non-2xx response or network error without logging the recipient email or the API key.

| Variable | Format |
|---|---|
| `MAIL_PROVIDER` | `log` or `resend` (default `log`) |
| `MAIL_FROM` | Required when `MAIL_PROVIDER=resend` (email or `Name <email>`) |
| `MAIL_RESEND_API_KEY` | Required when `MAIL_PROVIDER=resend` (`re_...`) |
| `WEB_BASE_URL` | URL without a trailing slash (for example `http://localhost:5173`); used to build email links |
| `PAYMENT_RECOVERY_BASE_URL` | Optional URL (trailing slash stripped); base of the `/pay/<token>` payment confirmation link. Unset means payment recovery is off |
| `EMAIL_VERIFICATION_TTL_SECONDS` | Integer, minimum 60, default `86400` (24 h) |
| `BIDDER_RECOVERY_TTL_SECONDS` | Integer, minimum 60, default `900` (15 min); lifetime of a bidder recovery link |
| `PASSWORD_RESET_TTL_SECONDS` | Integer, minimum 60, default `3600` (1 h); lifetime of a password reset link |

`NotificationKind` includes `settlement_action_required_bidder`, `athlete_email_verification`, `athlete_signup_duplicate_notice` and `payout_sent_athlete` in addition to the settlement kinds.

## Privacy

Retention policy, data inventory, processors and the export and deletion runbook: [`docs/runbooks/data-retention-policy.md`](docs/runbooks/data-retention-policy.md). Spec: `docs/specs/2027-01-01-hyr-98-gdpr-export-delete-design.md`.

## Branded types

Domain scalars (entity ids, `NormalizedEmail`, `Cents`, Stripe ids, `TrustScore`, `IanaTimezone`) are branded types living in `src/common`, which never imports `@prisma/client`. Validating constructors (`cents()`, `trustScore()`, `ianaTimezone()`, `normalizeEmail()`) build them. Only `*.db.ts` files and these constructors cast to a brand; services never do.

## Conventions

- **Error codes and logging**: services throw snake_case codes (`NotFoundException('athlete_not_found')`) and log the readable detail with a per-service `Logger` at the throw site (`warn` for not-found, with ids). `src/common` helpers throw `Error` with only a code (`cents_invalid`, ...) and never log; callers log.
- **No barrel files**: import the specific file without an extension (`../common/ids`). `tsc-alias --resolve-full-paths` adds `.js` in `dist` at build time (`moduleResolution: Bundler`).
- **Tests**: service specs use `Test.createTestingModule` with `mockDeep<XDb>()` from `vitest-mock-extended` as the db provider; decorator metadata comes from `emitDecoratorMetadata` in `tsconfig.json` (Vitest 5 on Vite 8 emits it natively, no swc plugin). Helper specs in `src/common` are plain.
- TypeScript targets ES2025.

## Web auth (HYR-30)

The web app keeps the access token in memory only. The refresh token lives in an httpOnly, SameSite=Strict cookie (`hyrox_refresh`, path `/session`) owned by SvelteKit routes that proxy the Nest `/auth/*` endpoints: `POST /session/login`, `/session/signup`, `/session/refresh`, `/session/logout`. The refresh token never appears in a JSON response to the browser. Because these routes need a runtime, the web deploy adapter must be a server adapter, not static.

- `web/src/lib/auth/session.svelte.ts` is the session store (bootstrap on load, single-flight refresh, `navigator.locks` across tabs).
- `web/src/lib/auth/authed-fetch.ts` wraps `fetch` with the bearer token, a proactive refresh 30 s before expiry and one retry on 401. Use it for every API call.
- The BFF reads the backend URL from `VITE_API_BASE_URL` and uses a fixed 30-day cookie lifetime matching the backend default.
- Auth throttle (HYR-31): the BFF overwrites `X-Forwarded-For` with SvelteKit's `getClientAddress()` on every `/session/*` call, and Nest trusts `TRUST_PROXY_HOPS` hops so the 10/min throttle on `/auth/login|signup|refresh` is per client IP. Production notes (for HYR-32):
  - With hops >= 1, do not expose `/auth/*` publicly on the API ingress; a direct caller could spoof `X-Forwarded-For` and bypass the limit.
  - Hop count must match the real topology (BFF straight to Nest = 1); re-verify after infra changes.
  - On adapter-node, set `ADDRESS_HEADER` and `XFF_DEPTH` for the web ingress, or `getClientAddress()` returns the ingress IP.
  - The throttler store is in-memory per API instance, so N replicas allow up to N times the limit.

## Workspaces and body map (HYR-7)

The repo is an npm workspace: the backend stays at the root, with two packages beside it.

- `shared/` (`@hyrox-sponsor/shared`): framework-free zone model. `body-zone.ts` (`BODY_ZONES`, `BodyZone`), `body-zone-labels.ts`, `body-map-geometry.ts` (views, silhouette and region paths, `regionsForZone`). Import from the specific file, e.g. `@hyrox-sponsor/shared/body-zone`.
- `web/`: SvelteKit + Tailwind + Vitest. Run `npm run -w web dev`, then open `/dev/body-zones` for the 3D spotlight harness and `/account/floor-prices` for the floor-price setup. Checks: `npm run -w web check`, `npm run -w web test`, `npm run -w web build`. Shared: `npm run -w shared test`.

`web/src/lib/body-zones/BodyZoneSpotlight.svelte` (3D picker with SVG fallback and keyboard zone list):

- `zones?: SpotlightZone[]` with `availability: 'available' | 'held' | 'sponsored'`.
- `selected: BodyZone | null` (bindable) and `onselect(zone | null)` callback.

`LEFT_*` is the athlete's own left (viewer's right on the front view). The artwork is a placeholder: replace the path strings in `shared/src/body-map-geometry.ts` to swap it.

## Guest card capture (HYR-61)

- `web/src/lib/bidder/GuestCardCapture.svelte` collects a guest's email and saves a card via Stripe Elements (setup intent from `POST /bidders/setup-intents`). Open `/dev/card` for the harness; it does not gate bidding.
- Set `VITE_STRIPE_PUBLISHABLE_KEY` (Stripe publishable key, `pk_test_...`) for the web app. Without it the form shows "Card payments are not configured."

## Payment recovery session (HYR-70)

`POST /payment-recoveries/session` opens an on-session payment confirmation for a winner whose off-session charge needed 3-D Secure. Public, guest bidder: the credential is the signed recovery token from the emailed link.

- Body: `{ "token": string }`, 1 to 1024 chars. Unknown fields are rejected with `400 validation_failed`.
- `200` response: `{ amountCents, zone, raceName, deadlineAt (ISO), clientSecret, paymentMethodId }`, with `Cache-Control: no-store`. The page runs `confirmCardPayment(clientSecret, { payment_method: paymentMethodId })`.
- Token: HS256 JWT, `iss hyrox-api`, `aud hyrox-payment-recovery`, `sub` auction id, `bid` bid id, `exp` the payment action deadline. Signed with `BIDDER_JWT_SECRET` (distinct audience). Every use is re-checked against the database: auction `PAYMENT_ACTION_REQUIRED`, the `WON` bid equals the `bid` claim, deadline not passed.
- Errors, as `{ statusCode, message: <code>, error }`:

| Status | Code |
|---|---|
| 400 | `validation_failed` |
| 401 | `recovery_token_invalid` |
| 409 | `payment_not_confirmable` (intent processing, or no payment method) |
| 410 | `recovery_closed` (paid, failed, other payer, canceled, deadline passed) |
| 429 | throttled (10 per minute per IP) |
| 502 | `stripe_unavailable`, `stripe_misconfigured` |

- Dormant until slice C issues links; no new env var.
- Spec: `docs/specs/2026-12-05-hyr-70-sca-recovery-design.md`.

## SEO and social cards (HYR-107)

- Every public page renders `web/src/lib/seo/Seo.svelte` (title, description, canonical, Open Graph, Twitter card with `web/static/og-default.png`, 1200x630; source `og-default.svg`). Canonicals drop query strings.
- Web env: `VITE_SITE_URL` (optional, e.g. `https://hyroxsponsor.com`, no trailing slash). Used for canonical links, social cards, `/robots.txt` and `/sitemap.xml`. Unset falls back to the request origin, so set it in production to avoid a proxy-internal host.
- Private prefixes (`web/src/lib/routing/noindex-paths.ts`) get `X-Robots-Tag: noindex, nofollow` and a `Disallow` in `/robots.txt`. `/terms` and `/privacy` stay noindex until HYR-95 and are not in the sitemap.
- `/sitemap.xml` lists static routes plus races, auctions and athletes (capped at 5,000 URLs); if an upstream call fails it serves what it has. Cached 1 hour.

## Payment recovery page (HYR-125)

`/pay/<token>` is the page behind the recovery email link. It opens the session above and confirms the saved card with Stripe.js (3-D Secure runs in Stripe's own modal).

- Browser-only (`ssr = false`): the session `POST` and the client secret never touch the web server. The token travels in the URL path, so do not capture access-log paths for `/pay/*` on the web host. If that is unavoidable, the exposure ends at the payment deadline (24 hours at most).
- Web env: `VITE_API_BASE_URL`, `VITE_STRIPE_PUBLISHABLE_KEY`. The API's `CORS_ORIGINS` must include the web origin.
- Switch recovery on by setting the API's `PAYMENT_RECOVERY_BASE_URL` to the web origin (no trailing slash) after the page is deployed. Unset means recovery off.
- Responses under `/pay` carry `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store` (`web/src/hooks.server.ts`).
- Retry is same-card only; the page cannot swap the payment method. A closed, paid or expired link shows one combined message.
- Spec: `docs/specs/2026-12-29-hyr-125-pay-recovery-page-design.md`.

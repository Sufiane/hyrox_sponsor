# Pre-deploy checklist: web + API production config (HYR-32)

Stripe-specific go/no-go items live in `docs/runbooks/stripe-launch-checklist.md`; alert rules in `docs/runbooks/payment-job-alerts.md`. This file covers everything else needed for the first deploy. Targets: web and API both on Railway. Automated deploys, setup and rollback: `docs/runbooks/railway-deploy.md` (HYR-104).

Status legend: **done** = closed in code, **open** = operational step, **[unverified]** = not confirmed in a real environment.

## 1. Deploy order

1. Provision Postgres and the object-storage bucket.
2. `npx prisma migrate deploy` against the production database (section 4).
3. Deploy the API; confirm it boots (env validation exits with `env_invalid` and logs the offending variable names).
4. Subscribe Stripe webhook events after the matching API build is live (events sent earlier are not replayed).
5. Deploy the web app last (the API DTO whitelist is strict; web calls new endpoints).

## 2. API environment

`src/config/env.validation.ts` is the source of truth; boot fails on a missing or malformed required value. Copy `.env.example`, replace every `local-dev-only` / `replace_me` value.

| Variable | Production value | Status |
|---|---|---|
| `DATABASE_URL` | Production Postgres URL | open |
| `PORT` | Railway-injected port (do not hardcode) | open |
| `NODE_ENV` | `production` | open |
| `JWT_SECRET`, `STAFF_JWT_SECRET`, `BIDDER_JWT_SECRET` | Three different random values, 32+ chars each (boot enforces length and distinctness) | open |
| `JWT_ACCESS_TTL_SECONDS`, `STAFF_JWT_TTL_SECONDS`, `BIDDER_TOKEN_TTL_SECONDS` | Defaults (900 / 900 / 86400) unless changed deliberately | open |
| `REFRESH_TOKEN_TTL_SECONDS` | Default 2_592_000 (30 d). Must equal the web user cookie `maxAgeSeconds` (section 3) | open |
| `STAFF_REFRESH_TOKEN_TTL_SECONDS` | Default 604_800 (7 d). Web staff cookie `maxAgeSeconds` now matches (HYR-32 fix) | done |
| `CORS_ORIGINS` | Exactly the public web origin(s), comma-separated, `https://`, no trailing slash. Empty means no browser origin is allowed. Authed browser calls go straight to the API, so this must include the web origin | open |
| `TRUST_PROXY_HOPS` | Real proxy count in front of Nest (BFF direct = 1; BFF behind internal LB = 2). Re-check after adding a CDN or LB. Default 0 makes the throttle bucket the proxy IP for everyone | open |
| `WEB_BASE_URL` | Public web URL, no trailing slash (boot rejects a trailing slash) | open |
| `RESULT_PROOF_URL_HOSTS` | Real Hyrox results host(s). Empty refuses every proof link | open |
| `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_ENDPOINT` | Production bucket (bib documents and result photos share it). Omit `STORAGE_ENDPOINT` for AWS S3; set it for R2/MinIO-style. Bucket must not be public; CORS on the bucket must allow the web origin for presigned POST uploads [unverified] | open |
| `STRIPE_MODE`, `STRIPE_SECRET_KEY`, `STRIPE_PLATFORM_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_CONNECT_RETURN_URL`, `STRIPE_CONNECT_REFRESH_URL` | See stripe-launch-checklist section C. Boot rejects key/mode mismatch and identical webhook secrets. Return/refresh URLs point at the web `/account/payouts` page over HTTPS | open |
| `MAIL_PROVIDER` | `resend` (default `log` sends nothing: verification, settlement, payout nudge and recovery emails all vanish) | open |
| `MAIL_FROM`, `MAIL_RESEND_API_KEY` | Required when `MAIL_PROVIDER=resend`; sending domain verified in Resend (SPF/DKIM) [unverified] | open |
| `PAYMENT_RECOVERY_BASE_URL` | Set to the web origin (no trailing slash) once the `/pay` page is deployed and stripe-launch-checklist A4 chose recovery on; unset means recovery off. Do not capture access-log paths for `/pay/*` on the web host | open |
| `EMAIL_VERIFICATION_TTL_SECONDS`, `BIDDER_RECOVERY_TTL_SECONDS` | Defaults (86400 / 900) | open |
| `AUCTION_SCHEDULER_ENABLED`, `PAYMENT_RECONCILIATION_ENABLED`, `JOB_MONITOR_ENABLED`, `TOKEN_PURGE_ENABLED` | See section 5 | open |
| `ALERT_WEBHOOK_URL`, `ALERT_MIN_SEVERITY`, `ALERT_COOLDOWN_MINUTES`, `ALERT_WEBHOOK_TIMEOUT_MILLIS` | Slack-compatible incoming webhook for job alerts and chargebacks; unset means log only. Secret, never log it. See `alerting.md` | open |

Never set `DEFAULT_ADMIN_DATABASE_URL` or `TEST_ADMIN_DATABASE_URL` in production (test-only).

## 3. Web environment and build

| Item | Detail | Status |
|---|---|---|
| Adapter | `adapter-auto` replaced with `adapter-node` (the `/session/*` and `/staff/session/*` BFF routes need a server runtime). `npm run -w web build` produces `web/build`; run with `npm run -w web start` (`node build`). Build verified locally | done |
| `VITE_API_BASE_URL` | Set in the web **build** environment (inlined at build time; changing it needs a rebuild). Unset falls back to `http://localhost:3000` silently, so a missing value ships a broken app | open |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Build-time too. `pk_live_` in live mode, matching `STRIPE_MODE` | open |
| Runtime env | adapter-node reads `PORT`, `HOST`, `ORIGIN` (public `https://` origin, needed for SvelteKit CSRF/form checks), `ADDRESS_HEADER` (`X-Forwarded-For`) and `XFF_DEPTH` (proxies in front of web) so `getClientAddress()` returns the real client IP | open |
| Client IP forwarding | HYR-31 (merged) forwards the client IP through the BFF; verify with two real clients from different IPs that throttle buckets differ | open |
| HTTPS | Refresh cookie is `Secure` outside dev, `HttpOnly`, `SameSite=Strict`. Serve web over HTTPS only | open |
| Refresh-cookie lifetime | User BFF `maxAgeSeconds` 2_592_000 hardcoded in `web/src/lib/server/session-handlers.app.ts`; must match `REFRESH_TOKEN_TTL_SECONDS`. Staff cookie 604_800 matches the staff default. If either backend TTL is changed, change the web constant too | open |
| `/dev/*` routes | `web/src/routes/dev/*` (body-map, card harness) ship in the production build. Decide: block in prod or accept | open |
| ToS copy | Add public-display sentence (name as "First L.", finish time) and bump the ToS version (HYR-21/HYR-23) | open |

## 4. Database and migrations

- Run `npx prisma migrate deploy` (never `migrate dev`) with the production `DATABASE_URL`, before the API deploy.
- Latest migrations on main include `20261012100000_add_race_results`, `20261213090000_*`, and the payout-nudge columns `20261222100000_add_race_entry_payout_hold_notified_at`, `20261222120000_add_race_entry_payout_reminders_sent`, `20261222130000_add_race_entry_payout_last_nudged`.
- Hand-written SQL objects (partial unique index `bid_one_leading_per_auction`, `athletes_adult_attestation_consistent` CHECK) are applied by migrations; do not let tooling regenerate or drop them (README "Hand-written SQL").
- Backups: Railway backups plus nightly off-site dump with restore-verify; setup, RPO/RTO and restore drill in `docs/runbooks/backups.md` [unverified until the first drill is logged].
- Test-mode and live-mode data never share a database (stripe-launch-checklist C5).
- Connection pool: each API instance opens its own Prisma pool; size against the Postgres connection limit [unverified].

## 5. Background jobs

All schedulers run in-process (`@nestjs/schedule`); there is no leader election.

| Job | Schedule | Flag |
|---|---|---|
| Auction scheduler (open/close/settle/payout/notify ticks) | interval tick | `AUCTION_SCHEDULER_ENABLED` |
| Payment reconciliation sweep | hourly at :17 | `PAYMENT_RECONCILIATION_ENABLED` |
| Connect readiness | hourly at :41 | `PAYMENT_RECONCILIATION_ENABLED` |
| Job monitor (`job_health` heartbeat, `job_alert`) | every 5 min | `JOB_MONITOR_ENABLED` |
| Refresh-token purge | daily 03:23 | `TOKEN_PURGE_ENABLED` |

- [ ] Decide the instance count. With N API replicas every enabled job runs N times (duplicate alert lines, duplicate emails if per-tick claims are not atomic [unverified]). Safest first deploy: one replica, or enable the flags on exactly one instance and set them `false` on the rest.
- [ ] Throttler store is in memory per instance: N replicas allow up to N x 10 auth attempts/min per IP.
- [ ] Confirm `job_health` heartbeat appears in logs within 5 min of boot. This is the log heartbeat, unrelated to the `/health` endpoint.

## 6. Network and ingress

- [ ] Restrict public access to `/auth/*` (and staff auth routes) on the API so only the web BFF reaches login, signup and refresh. Required with `TRUST_PROXY_HOPS` >= 1: a direct caller can otherwise send a random `X-Forwarded-For` and get a fresh throttle bucket per request. Alternative (separate ticket): shared-secret `X-BFF-Auth` header.
- [ ] `/stripe/webhooks/*` must stay publicly reachable and receive the raw body (`rawBody: true` is set in `main.ts`); do not put a body-rewriting proxy or WAF rule in front.
- [ ] `helmet()` is on; CORS is allowlist-only. No further API config needed.
- [ ] Health checks: set the Railway healthcheck path to `/ready` on the API service (Settings, Deploy, Healthcheck Path). `/health` is the pure liveness endpoint (no DB) for external uptime monitors and manual checks. Railway has a single healthcheck that runs at deploy time and gates the cutover from the old to the new deployment; it is not continuous and does not restart a running service. So `/ready` is the deploy gate (no cutover to a build that cannot reach Postgres) and `/health` lets a monitor tell "process down" from "DB down" [unverified: confirm Railway healthcheck semantics in the dashboard at first deploy].
- [ ] `/health` and `/ready` are intentionally public (outside the BFF-only restriction on `/auth/*`) and unthrottled. They return only `ok` or `db_unavailable`. `/ready` answers within 2 s; the Railway default healthcheck timeout is fine [unverified].
- [ ] Graceful shutdown is enabled (`enableShutdownHooks`); set Railway's drain time to cover an in-flight scheduler tick [unverified].

## 7. Monitoring and alerts

- [ ] Log platform with alert rules from `payment-job-alerts.md` section 4 (any `job_alert` error, any `stripe_dispute_opened`, missing `job_health` for 15 min). Job alerts and `stripe_dispute_opened` can also be pushed to a webhook (`ALERT_WEBHOOK_URL`, `alerting.md`); missing `job_health` is still log-platform only.
- [ ] External uptime monitor on `/health` (page) and `/ready` (alert). Delivery is infra; nothing in this repo.
- [ ] Named on-call for payment alerts and chargeback deadlines.
- [ ] Error tracking (Sentry or equivalent) for web and API: not integrated [unverified]; decide.
- [ ] Staff accounts created with `npm run staff`. Staff need an access path to review race results (`staff/race-results` API/CLI; no staff web UI) or results stay unverified.

## 8. In-flight work to add before launch

Open or recently merged PRs and tickets that add config, migrations or jobs. Re-check each against this file when it merges.

| Ref | State | Adds | Deploy note |
|---|---|---|---|
| #166 (HYR-78) | merged | Migration `20261222130000_add_race_entry_payout_last_nudged`; staff `GET /staff/blocked-payouts`, `POST /staff/blocked-payouts/:id/nudge`; blocked-payout reminder emails | Needs `MAIL_PROVIDER=resend` to reach athletes; staff accounts for the endpoints |
| #168 (HYR-85) | merged | `GET` payout-holds endpoint, settlement skips unready athletes; no migration | Deploy API before web |
| #167 (HYR-82) | open | Migration `20261222140000_add_race_entry_payout_pre_open_nudged_at`; new pre-open payout nudge tick in the auction scheduler; new `notifier` message | Migration before API; covered by `AUCTION_SCHEDULER_ENABLED`; needs real mail provider |
| HYR-80 | in progress | Held-auction metric and alert | New `job_alert` code: add to alert rules in `payment-job-alerts.md` when merged |
| HYR-81 | in progress | Web per-entry held-auction UI | Web after API |
| HYR-83 | in progress | Staff views of payout readiness | Web after API; no config expected [unverified] |

## 9. Manual end-to-end (skipped in HYR-30)

On a deployed HTTPS environment:

- [ ] Refresh cookie flags in a real browser (`Secure`, `HttpOnly`, `SameSite=Strict`, correct expiry).
- [ ] Two-tab refresh race.
- [ ] Silent refresh after access-token expiry.
- [ ] 429 message after repeated bad logins; a second client IP is not throttled by the first.
- [ ] Signup, email verification link (uses `WEB_BASE_URL`), login, Connect onboarding return URL, bib/proof upload to the production bucket.
- [ ] First live auction end to end (stripe-launch-checklist D4).

## 10. Rollback

See `docs/runbooks/railway-deploy.md` (Rollback). Short form: redeploy the previous Railway deployment per service (API first); migrations are forward-only, so ship backward-compatible migrations and fix schema problems with a new forward migration or a backup restore.

## 11. Local testing setup (reference)

`docker compose up` (Postgres on 5435, MinIO on 9005), `npx prisma migrate deploy`, run Nest on 3000, copy `web/.env.example` to `web/.env`, `CORS_ORIGINS` includes `http://localhost:5173`, `npm run -w web dev`. `/session/*` calls are server-to-server and need no CORS; authed browser calls do.

# HYR-98: GDPR data export and account deletion (athlete + bidder) - Design

Date: 2027-01-01. Ticket: HYR-98 `feat(privacy): gdpr export and account deletion`. Plan: `docs/plans/2027-01-01-hyr-98-gdpr-export-delete.md`.

Status: DRAFT for approval. The retention policy (section 5) is undecided by the business; the defaults below are conservative and must be approved (they go in the PR description).

## 1. Problem

Athletes and bidders have no way to get a copy of their data or to leave. `web/src/routes/privacy` is a draft notice. Acceptance (from the ticket): athlete and bidder export; delete/anonymize while preserving financial/ledger records required by law; retention jobs for proofs and bib/KYC docs per policy (may be deferred); policy documented.

## 2. Scope

In:
- Authenticated, throttled JSON export for athletes and bidders.
- Deletion for both: request, emailed confirm, 14-day grace, cancel, scheduled anonymization, blocker check (409).
- Session revocation, file deletion (bib/KYC docs, proofs), PII anonymization in place.
- Web UI: `/account/privacy` (athlete), `/bidder/privacy` (bidder), confirm pages.
- Retention policy document `docs/runbooks/data-retention-policy.md`.

Out (own tickets, not footnotes):
- Retention sweep jobs for still-active accounts (bib/KYC docs, proof media): policy documented now (A8), job deferred.
- Stripe Connect account closure and Stripe customer deletion (decision in 6.5).
- Purge of expired/used deletion-request rows (model on HYR-36 token purge).
- Ledger/financial-record expiry (nothing deletes them in this ticket).
- Staff-initiated deletion on behalf of a user; staff console entry.
- Legal copy for the privacy notice (needs counsel).

## 3. Existing building blocks (verified in repo)

- Athlete auth: `JwtAuthGuard` + `@CurrentAthleteId()`; refresh tokens in `RefreshToken` (`RefreshTokenDb.revokeAllForAthlete`). Access JWTs stay valid up to 15 min after revocation (no athlete `tokensValidAfter`, noted in HYR-97). Anonymization must therefore also make the guard fail for anonymized athletes (see 6.3).
- Bidder auth: no password. `X-Bidder-Token` JWT carrying `tokenVersion`; `BidderAuthenticator.authenticate` (src/bidder-portal) checks version against `Bidder.tokenVersion`. Bumping `tokenVersion` revokes all bidder tokens. A hand-written DB trigger (`bump_bidder_token_version`) also bumps it whenever `default_payment_method_id` changes.
- Bidder login = emailed recovery link (`BidderRecoveryToken`, `request-bidder-recovery` / `redeem-bidder-recovery` usecases).
- Email token pattern: `PasswordResetService` + `PasswordResetTokenDb` + `createPasswordResetToken`/`hashPasswordResetToken` (32 random bytes, sha256 hex stored, 60 s cooldown, `withMinimumDuration`, background mail send, `Notifier`, idempotency key `<kind>:<tokenId>`).
- Throttling: global `ThrottlerGuard`, per-route `@Throttle({ default: { limit, ttl } })`; `SENSITIVE_ROUTE_LIMIT` 10/60 s, `RESEND_ROUTE_LIMIT` 3/60 s (src/auth/auth.controller.ts); bidder portal uses 30 and 60 per 60 s.
- Usecase layout: `<module>/usecases/<op>/<op>.usecase.ts`, `.usecase.db.ts`, `.module.ts` (see `src/bidders/usecases/*`).
- Scheduled jobs: `@Cron` task + service, `running` re-entrancy flag, env toggle (`TOKEN_PURGE_ENABLED`), batch drain (src/token-purge).
- Storage: `DocumentStorage` (`delete`, `signedGetUrl`), keys branded `DocumentKey`, `ResultProofKey`, `SponsorshipProofKey`.
- Errors: `DomainError` subclasses map to HTTP via `DomainErrorFilter`; body `{ statusCode, message: <snake_case code>, error }`.
- Tests: vitest (root `vitest run`, `web`/`shared` own vitest), `*.int.spec.ts` against throwaway Postgres.
- Brands: `.ts` files in `src/common` with validating constructors (`ids.ts`, `email.ts`, `password-reset-token-hash.ts`). No barrel files.

Data inventory (schema.prisma):

| Data | Table.column | Personal? |
|---|---|---|
| Athlete identity | athletes: name, email, country, password_hash, is_adult, tos_*, ban_reason | yes |
| Athlete Stripe | athletes.stripe_connect_* | yes (linked identifiers), also payout record |
| Bidder identity | bidders: email, card_brand, card_last4, default_payment_method_id, stripe_customer_id | yes |
| Bib/KYC | race_entries: bib_number, verification_document_key (S3), rejection reason | yes |
| Result proof | race_results: proof_photo_key (S3), proof_url, finish time | yes |
| Sponsorship proof | sponsorship_proofs: media_key (S3) | yes (athlete body/photo/video) |
| Auth tokens | refresh_tokens, email_verification_tokens, password_reset_tokens, bidder_recovery_tokens | transient |
| Money | auctions (commission, fee, transfer id), bids, escrow_transactions | financial record |
| Disputes | disputes.reason, resolution_notes, raised_by (bidder id) | yes, free text |
| Trust | strikes.reason, athletes.strike_count | yes |
| Audit | staff_action_logs (targetType/targetId/detail) | references only |
| Webhooks | stripe_webhook_events | no (ids) |

## 4. Approaches considered

Deletion model:
- A. Hard delete rows. Rejected: FKs from Auction/Bid/Escrow/Dispute/Strike would cascade-destroy ledger records the law requires.
- B. Anonymize in place (keep row id, overwrite PII, add `anonymized_at`). Chosen: every financial FK stays valid, no data migration of child rows, idempotent re-run.
- C. Move PII to a separate table and delete that. Rejected: large refactor across all reads for the same result.

Request flow:
- A. Immediate delete on authenticated click. Rejected: a hijacked 15-minute session (or a bidder token on a shared device) could destroy an account irreversibly.
- B. Request, emailed confirm, 14-day grace, cancel, scheduled job. Chosen: confirm proves mailbox control (same as password reset), grace gives an undo and a window to export, job re-checks blockers at execution.
- C. Request + confirm, immediate execute. Viable fallback if the grace period is rejected: drops the cancel endpoint, the scheduler's delay and one table column; about 250 fewer lines. Listed as open decision D1.

Export delivery:
- A. Async job + emailed link. Rejected: per-subject data is small (tens of rows); needs object storage for exports and another purge.
- B. Synchronous authenticated JSON download, throttled. Chosen.

Request-row storage: one table per actor (`AthleteDeletionRequest`, `BidderDeletionRequest`) with real FKs, matching `PasswordResetToken` / `StaffPasswordResetToken` precedent. A polymorphic single table was rejected (nullable FKs + hand-written CHECK that Prisma drift tooling would try to drop).

## 5. Retention policy (numbered assumptions, for approval)

All numbers are conservative defaults chosen without legal input. A1 to A5 are the ones that most need counsel or business sign-off.

- A1. Financial and audit records are retained, not deleted, for 10 years after the auction closes: `auctions` money columns and outcome, `bids`, `escrow_transactions`, `disputes` (row, status, resolution), `strikes`, `stripe_webhook_events`, `staff_action_logs`. 10 years is the upper end of common EU accounting rules (FR 10, DE 8 to 10, IE 6); choosing the top of the range is the conservative legal choice. This ticket ships no job that deletes them; the number is documentation.
- A2. Deletion anonymizes in place; it never deletes a row that a retained record references. After anonymization no retained row contains name, email, country, IP, card brand/last4, or free text written by the subject.
- A3. Athlete anonymization overwrites: `name = 'Deleted athlete'`, `email = 'deleted-<id>@deleted.invalid'` (frees the real address), `password_hash` = hash of 32 random bytes, `country = null`, `country_public = false`, `ban_reason = null`, `stripe_connect_requirements_due = null`, `is_adult`/`tos_*` kept (consent evidence, no identity), sets `anonymized_at`. Stripe ids retained (A9). Floor prices deleted. Refresh/verification/reset tokens deleted.
- A4. Bidder anonymization overwrites: `email = 'deleted-<id>@deleted.invalid'`, `card_brand`, `card_last4`, `default_payment_method_id = null` (trigger bumps `token_version`; also bumped explicitly), sets `anonymized_at`. `stripe_customer_id` retained (A9). Recovery tokens deleted.
- A5. Files: at anonymization the athlete's bib/KYC documents (`race_entries.verification_document_key`), result proof photos and sponsorship proof media are deleted from storage and the key columns set to null (review status and timestamps kept). Tradeoff: this removes evidence usable in a late card chargeback. Because deletion is blocked until every auction is terminal and paid out, we accept that; alternative in D2.
- A6. Free text: `disputes.reason`/`resolution_notes` and `strikes.reason` are retained as part of the financial/trust record under A1 and assumed to hold no subject identity beyond what A2 strips; the plan includes a check of the writers of these fields. `race_entries.bib_number` and `verification_rejection_reason` are nulled (bib is an identifier).
- A7. Deletion is blocked (409 `account_deletion_blocked`, body lists blocker codes) while any of:
  - athlete: `athlete_banned`; `auction_open` (own entry has an auction with status SCHEDULED or OPEN); `auction_unsettled` (CLOSED with outcome in PENDING, AWAITING_PROOF, PROOF_APPROVED, PAYMENT_PENDING, PAYMENT_ACTION_REQUIRED); `payout_pending` (outcome COMPLETED or PROOF_APPROVED with `paid_out_at` null); `dispute_open` (status OPEN or ARBITRATION on own auctions).
  - bidder: `bid_leading` (LEADING bid on SCHEDULED/OPEN auction); `auction_unsettled` (own bid is the leading/winning bid of a CLOSED auction in the unsettled outcomes above); `hold_active` (escrow AUTHORIZED with no later CAPTURED, VOIDED or REFUNDED for the same payment intent); `dispute_open` (raised by the bidder, OPEN or ARBITRATION).
  - Banned athletes cannot delete (fraud prevention, GDPR Art. 17(3)(e) and (f)); their record stays until ban is lifted. Open decision D3.
- A8. Retention for data of still-active accounts, documented now, job deferred: bib/KYC documents deleted 90 days after the race date once verification is VERIFIED or REJECTED; rejected documents 30 days after rejection; sponsorship and result proof media 180 days after the auction reaches a terminal outcome (covers the usual 120-day card dispute window plus margin). Metadata rows kept. Until the follow-up job ships, A5 is the only file-deletion path.
- A9. Stripe: deletion makes no Stripe API call. `stripe_connect_account_id` and `stripe_customer_id` are retained on the anonymized rows (needed to reconcile ledger and payouts). Connect closure and customer deletion are a follow-up (6.5). The privacy notice must say card data lives at Stripe.
- A10. Email: the app stores no outbound email content; addresses are not logged (logs carry ids). Delivery provider (Resend) keeps its own logs under its retention; it is listed as a processor in the policy document.
- A11. Timings: confirm-link TTL 24 h; request cooldown 60 s; grace period 14 days (`ACCOUNT_DELETION_GRACE_DAYS`, min 1 for tests); executor runs daily; a scheduled deletion whose blockers reappear is skipped and retried next run (never auto-cancelled), with a warn log.
- A12. Re-use: after anonymization the same email may sign up again as a fresh athlete, or bid again as a fresh bidder. Banned athletes cannot (A7).
- A13. Export contains only data about the requester: no password hash, token hashes, other parties' emails or names (athlete export shows bidders only as bid amounts and times; bidder export shows athlete public display name, which is already public). Bib/KYC documents and proofs appear as 15-minute signed URLs. Export stays available during the grace period and is refused after anonymization (the session is dead anyway).
- A14. Export format: single JSON document, `schemaVersion: 1`, ISO-8601 UTC timestamps, money as integer cents plus `currency`, `Content-Disposition: attachment`, `Cache-Control: no-store`.

## 6. Design

### 6.1 Export

Endpoints:
- `GET /athletes/me/export` (`JwtAuthGuard`), `GET /bidders/me/export` (`X-Bidder-Token`).
- Throttle `{ limit: 3, ttl: 60_000 }` (same as `RESEND_ROUTE_LIMIT`: heavy read, low legitimate frequency).
- 200 JSON attachment `hyrox-<athlete|bidder>-export-<yyyy-mm-dd>.json`.
- Errors: 401 `invalid_token` / `bidder_token_required`; 404 `athlete_not_found` / `bidder_not_found`.

Layering:
- `src/athlete-export/`: `athlete-export.controller.ts` -> `athlete-export.service.ts` (assembly, signed URLs via `DocumentStorage`, no ORM) -> `athlete-export.db.ts` (one read per aggregate, explicit `select`, excludes secrets by construction) ; `athlete-export.mapper.ts` pure function record -> `AthleteExportJson`.
- `src/bidder-export/`: same, auth through `BidderAuthenticator` (exported module exists: `bidder-authenticator.module.ts`).
- Shared contract `shared/src/data-export.ts`: `AthleteExportJson`, `BidderExportJson`, `DATA_EXPORT_SCHEMA_VERSION`. Web and API both import it (pattern: `shared/src/password-reset.ts`, `bidder-portal.ts`).
- Allow-list, not deny-list: db `select`s name the exported fields; a contract spec fails if a new `Athlete` column appears without an explicit include/exclude decision (column list snapshot).

Athlete export sections: `profile`, `verificationState`, `zoneFloorPrices`, `raceEntries` (bib, division, status, document signed URL), `raceResults`, `auctions` (zone, prices, outcome, commission, fee, payout dates, proof status + signed URL), `disputes`, `strikes`, `exportedAt`.
Bidder export sections: `profile` (email, card brand/last4, created), `bids` (auction ref, athlete public name, zone, amount, status), `escrowTransactions`, `disputes`, `exportedAt`.

### 6.2 Deletion state machine

`*DeletionRequest` row: `id`, `<actor>Id` FK (cascade), `tokenHash` unique, `tokenExpiresAt`, `confirmedAt?`, `scheduledFor?`, `cancelledAt?`, `executedAt?`, `createdAt`. At most one active (not cancelled, not executed) per subject, enforced in the db in a transaction (and a partial unique index is avoided on purpose, see the drift note in 6.6; the transaction is the guard, like HYR-97 token issue).

```
none --request--> pending_confirmation --confirm(token)--> scheduled --job at scheduledFor--> executed
                        |  (expires 24h)                      |  cancel (authenticated)
                        v                                      v
                     expired                               cancelled
```

Endpoints (athlete under `/athletes/me/deletion`, bidder under `/bidders/me/deletion`):
- `GET` status: `{ state, scheduledFor?, blockers[] }`. No-store.
- `POST` request (authenticated, throttle 3/60 s): checks blockers (409), 60 s cooldown, issues token, mails link. 202 `{ status: 'account_deletion_requested' }`.
- `POST confirm` (`/auth/account-deletion/confirm` for athlete, `/bidders/deletion/confirm` for bidder; token only, unauthenticated, throttle 10/60 s, `Cache-Control: no-store`): consumes token atomically, re-checks blockers, sets `confirmedAt`, `scheduledFor = now + grace`, mails "scheduled, cancel here". 204. Invalid/expired/used: 400 `account_deletion_token_invalid`. Confirm is token-only because the link is opened from a mail client that often has no session (bidder especially).
- `DELETE` cancel (authenticated): sets `cancelledAt`. 204. Idempotent 404 `account_deletion_not_found` when none active.

Error codes: 409 `account_deletion_blocked` (body adds `blockers: string[]`; requires a small `DomainErrorFilter` extension: `AccountDeletionBlockedError extends ConflictError` carrying `blockers`), 409 `account_deletion_already_requested`, 429 throttled, 400 `account_deletion_token_invalid`.

### 6.3 Anonymization usecases

`src/athlete-deletion/usecases/anonymize-athlete/anonymize-athlete.usecase.ts` + `.usecase.db.ts`; `src/bidder-deletion/usecases/anonymize-bidder/...` likewise. The daily task calls `execute(requestId)` per due row.

Athlete, ordered for crash safety:
1. Re-check blockers (db read). If any: return `blocked`, leave row scheduled.
2. Read file keys (bib doc, result proof, sponsorship proof) for the athlete.
3. One transaction: overwrite Athlete PII (A3), null bib/document/proof keys and bib reason, delete floor prices and all token tables, revoke refresh tokens, set `anonymized_at`, set request `executedAt`. Keys read in step 2 are returned.
4. After commit: delete each file via `DocumentStorage.delete`, swallow-and-log per file (`storage_delete_failed key=...`). A failed delete leaves an orphan object, not a privacy leak in the DB; the follow-up purge job lists orphans. Order (DB first, then files) chosen so a crash never leaves a live account with missing files; files are idempotent to delete.

Access token after anonymization: `JwtAuthGuard` currently trusts the JWT for up to 15 minutes. Decision: the guard (or `AthleteService.getById`) rejects `anonymized_at != null` with 401; since the guard has no DB read today, the plan adds the check only on the endpoints that matter (`/auth/me` and every `@CurrentAthleteId` route already loads the athlete row or mutates by id; anonymized row has no password so refresh/login are dead). Residual 15-minute window of stale reads of empty data is accepted (open decision D5).

Bidder: the same shape; step 3 deletes recovery tokens, sets PII nulls, `tokenVersion + 1` (trigger also fires), sets `anonymized_at`; no files.

Public surface: `public-athletes.db.ts`, `athlete-search.db.ts`, and the public-auction mappers exclude `anonymized_at != null` from search and profile (404 `athlete_not_found`); historic public auction results show the name "Deleted athlete".

### 6.4 Scheduler

`account-deletion.task.ts` (`@Cron('47 3 * * *')`, `running` flag, `ACCOUNT_DELETION_ENABLED` env toggle default false in dev, true in deploy env like `TOKEN_PURGE_ENABLED`), `account-deletion.service.ts` selects due rows in batches of 50 (`scheduledFor <= now`, not cancelled, not executed) and calls the two usecases. Also registered in job health (`src/job-health`) if that module has a registration pattern (plan task checks).

### 6.5 Stripe decision (follow-up, justified)

Not in this ticket. Reasons: (1) both operations are irreversible external side effects needing their own retry/outbox semantics, since a DB commit followed by a failed Stripe call cannot be rolled back; (2) Connect account closure requires zero balance, no pending payouts and is a platform-liability decision (Stripe negative-balance rules) that the business has not made; (3) deleting a Stripe customer detaches saved cards and deletes its history view, which interacts with chargeback handling (A5/A8); (4) retained ids keep the door open, because anonymization never drops them. The follow-up ticket: `stripe_cleanup_pending` marker set at anonymization, a job that calls `customers.del` / `accounts.del` idempotently with backoff, and a dashboard-free test plan with Stripe test mode. Until then the policy document states that card and Connect data remain at Stripe as an independent controller/processor.

### 6.6 Data and migration

Prisma changes:
- `Athlete.anonymizedAt DateTime? @map("anonymized_at") @db.Timestamptz(3)`; same on `Bidder`.
- `AthleteDeletionRequest` (`athlete_deletion_requests`), `BidderDeletionRequest` (`bidder_deletion_requests`), index `(<actor>_id)` and `(scheduled_for)` for the executor.
- Athlete and Bidder gain the back-relation.

Migration `20270101100000_add_account_deletion` (timestamp style as in prisma/migrations). Drift check before and after (README "Hand-written SQL" section): must show only the new columns/tables beforehand and `-- This is an empty migration.` afterwards, with no `DROP` of `bid_one_leading_per_auction`, `athletes_adult_attestation_consistent`, the floor-price CHECK, or the `bidders_bump_token_version` trigger/function.

Because `Athlete.email` and `Bidder.email` are `@unique`, the placeholder embeds the row id, which is unique by construction.

### 6.7 Web

- Athlete: `web/src/routes/account/privacy/+page.svelte` (two cards: "Download my data", "Delete my account" with blockers list, pending/scheduled state with cancel). Confirm page `web/src/routes/account/privacy/confirm-deletion/+page.svelte` reads `?token=`, POSTs via a BFF route `web/src/routes/session/account-deletion/confirm/+server.ts` (same shape as `session/password-reset/confirm`). After scheduling, copy states the date and the 14-day undo.
- Bidder: `web/src/routes/bidder/privacy/+page.svelte` (+ `+page.ts` `ssr = false`, like bids), token from `bidder-token-store`, confirm page `web/src/routes/bidder/privacy/confirm-deletion/+page.svelte` calling the API directly (bidder API client pattern `web/src/lib/bidder/bidder-api.ts`).
- Download: `fetch` with auth -> `Blob` -> object URL -> temporary anchor `download`; shared helper `web/src/lib/privacy/download-json.ts`. The athlete path uses `createAuthedFetch`.
- Links from account navigation and bidder bids page footer; privacy page gets a link to the new pages (copy stays draft).
- Error text via existing `error-code.ts` / `portal-errors.ts` patterns; blocker codes map to plain-language strings in `web/src/lib/privacy/blocker-copy.ts`.

### 6.8 Conventions applied

Hexagonal split (service without ORM, `*.db.ts` alone imports Prisma), usecases for anonymize and request/confirm logic, explicit return types, no single-letter names, no barrels, snake_case codes with `Logger` detail, brands reused (`AthleteId`, `BidderId`, `NormalizedEmail`) plus new `AccountDeletionTokenHash` (64 hex, in `src/common/account-deletion-token-hash.ts`, same as `password-reset-token-hash.ts`) and `DeletionRequestId` in `ids.ts`; cast to brands only in `*.db.ts`; numeric separators; describe-per-condition vitest; pinned deps (no new dependencies expected).

## 7. Testing strategy

- Unit (vitest): service/usecase logic with mocked db; mapper pure tests; controller throttle metadata; DTO validation.
- Db specs (mocked Prisma, like `refresh-token.db.spec.ts`): query shape, selects never include `passwordHash`/token columns.
- Integration (`*.int.spec.ts`, throwaway Postgres): anonymize athlete with auctions/bids/escrow present -> ledger rows intact, FKs intact, PII gone, email reusable; bidder trigger interaction; blockers per state; token single-use race.
- Contract spec: export key snapshot vs Prisma `Athlete`/`Bidder` model fields (fail when a new column has no decision).
- Web (vitest + testing-library patterns already in repo): page states (idle, blocked, pending, scheduled, done), download helper, confirm page success/invalid.

## 8. Risks

- Blocker logic must match the real settlement state machine; wrong rule either strands accounts or destroys live money flows. Mitigation: integration tests per outcome enum value, reviewed by whoever owns settlement.
- Stale 15-minute access token after anonymization (D5).
- Orphaned S3 objects when storage delete fails (logged; follow-up job).
- `DomainErrorFilter` change touches a shared file used everywhere (additive field only; existing filter spec extended).

## 9. Open decisions

- D1. Keep the 14-day grace + cancel, or confirm-and-execute immediately (about 250 lines less)? Recommendation: keep grace.
- D2. A5: delete proof/bib files at anonymization (chosen) or retain proofs 180 days for chargeback evidence (needs the deferred retention job to be shipped first)?
- D3. Banned athletes: refuse deletion (chosen) or anonymize but keep a one-way email hash to prevent re-signup?
- D4. 10-year financial retention and the A8 day counts need business/counsel sign-off.
- D5. Accept 15-minute stale access-token window, or add athlete `tokensValidAfter` (separate ticket already noted in HYR-97)?
- D6. Stripe cleanup deferred (6.5): confirm.

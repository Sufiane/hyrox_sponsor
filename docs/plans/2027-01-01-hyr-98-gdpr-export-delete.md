# HYR-98 GDPR export and account deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Athletes and bidders can download their data as JSON and delete (anonymize) their account with a confirm step and 14-day grace, while financial/ledger records are preserved.

**Architecture:** Export = synchronous throttled authenticated JSON (service assembles, `*.db.ts` reads with allow-list selects). Deletion = per-actor request table, emailed confirm token, scheduled daily executor calling an anonymize usecase that rewrites PII in place and deletes files after commit. Blockers returned as 409 `account_deletion_blocked` with a `blockers` list.

**Tech Stack:** NestJS 12, Prisma 6.19 (Postgres), vitest 5 (root, `shared`, `web`), SvelteKit + Tailwind, `@nestjs/schedule`, existing `Notifier`, `DocumentStorage`.

**Spec:** `docs/specs/2027-01-01-hyr-98-gdpr-export-delete-design.md` (retention assumptions A1 to A14, open decisions D1 to D6).

## Global Constraints

- Conventional commits: `type(scope): lowercase imperative summary`; subagents too. Commit trailer per session attribution.
- Hexagonal split: `*.service.ts` and `*.usecase.ts` never import Prisma; `*.db.ts` and `*.usecase.db.ts` are the only ORM importers and return raw results (no domain throws). Call direction controller -> service -> usecase -> its own db.
- Usecases live at `<module>/usecases/<op>/<op>.usecase.ts`, `<op>.usecase.db.ts`, `<op>.module.ts`.
- Explicit return types on every function/method (eslint `explicit-function-return-type: error`).
- No single-letter variable names (except `i/j/k` in indexed `for`); no inline `if`; blank line before `if/for/while/return/throw` unless first in block; no nested function declarations; no `!!`.
- Constructor params `private readonly`.
- No barrel files; import from the specific file.
- Error messages are snake_case codes; human detail goes to `Logger` (`warn` for not-found) at the throw site. Pure helpers throw only the code.
- Brands: reuse `AthleteId`, `BidderId`, `NormalizedEmail` (`src/common/ids.ts`, `email.ts`); add `AccountDeletionTokenHash` and `DeletionRequestId`. Cast to a brand only in `*.db.ts` (ORM reads) or adapters, never in services. Two same-typed params must use brands.
- No new dependencies. If any is ever added: exact pin, no `^`/`~`.
- Comments only for non-obvious why; none by default.
- Numeric separators on literals of 5+ digits (`60_000`, `86_400`).
- Tests: vitest. `describe('when ...')` per condition; `it` titles state only the outcome; shared setup in that describe's `beforeEach`. Integration specs named `*.int.spec.ts`, guarded like `bidder-token-version-trigger.int.spec.ts`.
- Branches `hyr-98` (slice 1 branch naming per ticket rule: lowercase key, two-digit zero pad). Stage and stop for `/crit` before committing implementation work.
- Gate for every slice: `npm run verify` (format, lint, lint:arch, typecheck, workspaces checks, tests, build).

## Proposed ticket split (read first)

Estimates include tests, migration and docs. Hard cap about 800 lines per PR. Total about 4,900 lines, so one PR is not possible. The coordinator's two-slice shape (slice 1 export, slice 2 deletion) is kept as the outer grouping, but both slices exceed the cap and each is split further by actor and layer.

| PR | Ticket title | Layer / actor | Est. lines | Depends on |
|---|---|---|---|---|
| 1 (slice 1) | `docs(privacy): add data retention policy` | docs | 150 | none (approval gate for policy) |
| 2 | `feat(privacy): add athlete data export api` (incl. `shared/src/data-export.ts` athlete part, contract spec) | backend / athlete | 650 | 1 |
| 3 | `feat(privacy): add bidder data export api` (adds bidder part of the shared contract) | backend / bidder | 480 | 1; parallel to 2 |
| 4 | `feat(web): add athlete data export page` (`/account/privacy` download card, `download-json.ts`) | web / athlete | 330 | 2 |
| 5 | `feat(web): add bidder data export page` (`/bidder/privacy` download card) | web / bidder | 270 | 3, reuses helper from 4 (or re-add helper if 4 not merged) |
| 6 (slice 2) | `feat(privacy): add account deletion schema and contract` (Prisma, migration, drift check, shared contract, brands, env keys, filter extension for `blockers`) | schema/contract | 330 | 1 |
| 7 | `feat(privacy): add athlete account deletion api` (blockers, request/confirm/cancel/status, anonymize usecase, executor, public-surface filter) | backend / athlete | 900 (split 7a request/confirm/cancel/status ~450 and 7b anonymize + executor + public filter ~450) | 6 |
| 8 | `feat(privacy): add bidder account deletion api` (same shape, no files) | backend / bidder | 720 | 6; parallel to 7 |
| 9 | `feat(web): add athlete account deletion ui` | web / athlete | 380 | 7, 4 |
| 10 | `feat(web): add bidder account deletion ui` | web / bidder | 330 | 8, 5 |
| F1 | follow-up `feat(privacy): add retention sweep jobs for bib and proof files` (A8) | backend | ~450 | 7 |
| F2 | follow-up `feat(privacy): close stripe customer and connect account on deletion` | backend | ~500 | 7, 8 |
| F3 | follow-up purge of used/expired deletion-request rows and orphan files | backend | ~200 | 7, 8 |
| F4 | follow-up athlete `tokensValidAfter` (D5) | backend | ~250 | none |

Per-slice totals: slice 1 (export, PRs 1 to 5) about 1,880; slice 2 (deletion, PRs 6 to 10) about 2,660 plus follow-ups F1 to F4.

Independence: backend and web are separable per actor. Web PRs only need the shared contract and endpoint paths, so `backend-builder` and `frontend-builder` can run in parallel once the shared contract file and endpoint paths (this plan, Interfaces blocks) are merged or agreed; web merges after its backend. Within each layer, athlete and bidder are independent.

The task numbering below follows PR order. Execute one PR's tasks per branch.

---

## PR 1: retention policy doc

### Task 1: Retention policy document

**Files:**
- Create: `docs/runbooks/data-retention-policy.md`
- Modify: `README.md` (one link under a "Privacy" heading)

**Interfaces:** Produces the published A1 to A14 list that the PR description quotes for approval.

- [ ] **Step 1:** Copy spec section 5 verbatim into the runbook as a numbered list, add the data inventory table (spec section 3), a "Processors" list (Stripe, Resend, S3-compatible storage provider, Railway), and a "Not yet implemented" list (F1 to F4).
- [ ] **Step 2:** Add an "Operating the deletion feature" section: env `ACCOUNT_DELETION_ENABLED`, `ACCOUNT_DELETION_GRACE_DAYS`, how to inspect `*_deletion_requests`, manual cancel SQL, what to do on repeated `blocked` skips.
- [ ] **Step 3:** `npm run format:check` (docs not covered; skip if it errors on md) then commit: `git commit -m "docs(privacy): add data retention policy"`.

---

## PR 2: athlete export API

### Task 2: Shared export contract (athlete part)

**Files:**
- Create: `shared/src/data-export.ts`, `shared/src/data-export.spec.ts`

**Interfaces:**
- Produces: `DATA_EXPORT_SCHEMA_VERSION = 1 as const`; `type AthleteExportJson = { schemaVersion: 1; exportedAt: string; profile: {...}; verificationState: {...}; zoneFloorPrices: Array<{ zone: BodyZone; floorPriceCents: number }>; raceEntries: AthleteExportRaceEntry[]; raceResults: ...[]; auctions: ...[]; disputes: ...[]; strikes: ...[] }` with each nested type named and exported; `AthleteExportRaceEntry.documentUrl: string | null` (15-minute signed URL).

- [ ] **Step 1:** Write `data-export.spec.ts`: `when the schema version is read` -> equals 1; `when an export sample is typed` -> a fixture object satisfies `AthleteExportJson` (compile-time via `satisfies`).
- [ ] **Step 2:** `npm run test --workspace shared` expect FAIL (module missing).
- [ ] **Step 3:** Create the types exactly per the Interfaces block. Money fields end in `Cents`; timestamps are ISO strings.
- [ ] **Step 4:** Run shared tests and `npm run check --workspace shared`, expect PASS.
- [ ] **Step 5:** Commit `feat(privacy): add data export contract`.

### Task 3: Athlete export db + mapper

**Files:**
- Create: `src/athlete-export/athlete-export.db.ts`, `athlete-export.db.spec.ts`, `athlete-export.mapper.ts`, `athlete-export.mapper.spec.ts`, `athlete-export.db.int.spec.ts`

**Interfaces:**
- Produces: `AthleteExportDb.load(athleteId: AthleteId): Promise<AthleteExportRecord | null>`; `AthleteExportRecord` is the raw Prisma-shaped result type (declared in the db file, built from explicit `select`s); `toAthleteExportJson(record: AthleteExportRecord, input: { exportedAt: Date; documentUrls: ReadonlyMap<string, string> }): AthleteExportJson`.

- [ ] **Step 1:** db spec (mock `PrismaService`): `when the athlete exists` -> one `athlete.findUnique` with a `select` that contains no `passwordHash`, no token relations (assert by deep-walking the select object for forbidden keys `passwordHash`, `tokenHash`, `refreshTokens`, `emailVerificationTokens`, `passwordResetTokens`); `when the athlete is missing` -> `null`; `when the athlete is anonymized` -> `null` (where `anonymizedAt: null` is in the where, see Task 19; until then omit and add in Task 19).
- [ ] **Step 2:** mapper spec: `when a race entry has a document key` -> `documentUrl` from map; `when no document` -> `null`; `when a value is a Date` -> ISO string; `when a dispute was raised by a bidder` -> output has no bidder id or email.
- [ ] **Step 3:** contract spec in `athlete-export.mapper.spec.ts`: import `Prisma.AthleteScalarFieldEnum` and assert every field is in either `EXPORTED_ATHLETE_FIELDS` or `EXCLUDED_ATHLETE_FIELDS` (two exported const arrays in the mapper file). Fails when a future column lacks a decision.
- [ ] **Step 4:** Run `npx vitest run src/athlete-export` expect FAIL. Implement db and mapper. Only the db imports `@prisma/client`; casts to brands happen in the db.
- [ ] **Step 5:** int spec: seed athlete + entry + auction + bid + escrow + dispute; `load` returns all sections, and no bidder email anywhere in `JSON.stringify(result)`. Run `npm run test:integration -- athlete-export`.
- [ ] **Step 6:** Commit `feat(privacy): add athlete export read model`.

### Task 4: Athlete export service, controller, module

**Files:**
- Create: `src/athlete-export/athlete-export.service.ts`, `.service.spec.ts`, `athlete-export.controller.ts`, `.controller.spec.ts`, `athlete-export.module.ts`
- Modify: `src/app.module.ts` (import module)

**Interfaces:**
- Consumes: `AthleteExportDb.load`, `toAthleteExportJson`, `DocumentStorage.signedGetUrl(key, expiresInSeconds)`, `JwtAuthGuard`, `CurrentAthleteId`.
- Produces: `AthleteExportService.export(athleteId: AthleteId): Promise<AthleteExportJson>`; `GET /athletes/me/export`, `@Throttle({ default: { limit: 3, ttl: 60_000 } })`, headers `Cache-Control: no-store`, `Content-Disposition: attachment; filename="hyrox-athlete-export-<yyyy-mm-dd>.json"` (set via `@Header` for no-store and `@Res({ passthrough: true })` for the dated filename).

- [ ] **Step 1:** service spec: `when the athlete is missing` -> throws `NotFoundError('athlete_not_found')` and warns; `when entries have documents` -> `signedGetUrl` called once per key with 900; `when a signed-url call fails` -> export still returns with `documentUrl: null` and logs `export_signed_url_failed`.
- [ ] **Step 2:** controller spec: metadata check that the handler has throttle limit 3 / 60_000 and `JwtAuthGuard`; `when called` -> sets Content-Disposition with today's UTC date.
- [ ] **Step 3:** Run, expect FAIL; implement; run, expect PASS.
- [ ] **Step 4:** `npm run verify:fast`. Commit `feat(privacy): add athlete data export endpoint`.

---

## PR 3: bidder export API

### Task 5: Bidder export (contract part, db, service, controller)

**Files:**
- Modify: `shared/src/data-export.ts` (+ spec)
- Create: `src/bidder-export/bidder-export.{db,service,controller,mapper,module}.ts` with `.spec.ts` for each, plus `bidder-export.db.int.spec.ts`
- Modify: `src/app.module.ts`

**Interfaces:**
- Consumes: `BidderAuthenticator.authenticate(rawToken: string | undefined): Promise<BidderId>` (import `BidderAuthenticatorModule`).
- Produces: `BidderExportJson = { schemaVersion: 1; exportedAt: string; profile: { email: string; cardBrand: string | null; cardLast4: string | null; createdAt: string }; bids: [...]; escrowTransactions: [...]; disputes: [...] }`; `BidderExportDb.load(bidderId: BidderId)`; `BidderExportService.export(rawToken: string | undefined): Promise<BidderExportJson>`; `GET /bidders/me/export`, header `X-Bidder-Token`, throttle 3/60_000, no-store, attachment filename `hyrox-bidder-export-<date>.json`.

- [ ] **Step 1:** Tests first (same condition set as Tasks 3 and 4): select has no `tokenVersion`, `defaultPaymentMethodId`, `stripeCustomerId`, recovery tokens; bids expose athlete public name only (no athlete email); contract spec over `Prisma.BidderScalarFieldEnum` with `EXPORTED_BIDDER_FIELDS` / `EXCLUDED_BIDDER_FIELDS`; service `when token is missing` -> `UnauthorizedError('bidder_token_required')` from authenticator propagates; `when bidder row vanished` -> `NotFoundError('bidder_not_found')`.
- [ ] **Step 2:** Run expect FAIL; implement; expect PASS; int spec with a bidder holding bids on two auctions and an AUTHORIZED+CAPTURED escrow.
- [ ] **Step 3:** `npm run verify:fast`; commit `feat(privacy): add bidder data export endpoint`.

---

## PR 4: athlete export web

### Task 6: Download helper + athlete privacy page (download card)

**Files:**
- Create: `web/src/lib/privacy/download-json.ts`, `download-json.spec.ts`, `web/src/lib/privacy/privacy-api.ts`, `privacy-api.spec.ts`, `web/src/routes/account/privacy/+page.svelte`, `web/src/routes/account/privacy/privacy-page.spec.ts`
- Modify: account navigation component (find via `grep -rn "account/payouts" web/src/lib web/src/routes`) to add a "Privacy" link.

**Interfaces:**
- Produces: `downloadJson(response: Response, fallbackName: string): Promise<void>` (reads blob, filename from Content-Disposition else fallback, object URL + anchor click + revoke); `createPrivacyApi(fetchImpl: typeof fetch): { exportData(): Promise<Response> }` hitting `/athletes/me/export` through `createAuthedFetch`.

- [ ] **Step 1:** Specs: helper `when content-disposition has a filename` / `when absent`; api `when the server returns 429` -> error code `too_many_requests` mapped to "Try again in a minute"; page `when the button is clicked` -> calls api once, shows busy then success status; `when the request fails` -> `role="alert"` message.
- [ ] **Step 2:** Run `npm test --workspace web -- privacy` expect FAIL; implement using `ui-classes.ts` tokens and existing error-code helper; expect PASS.
- [ ] **Step 3:** `npm run verify:fast`; commit `feat(web): add athlete data export page`.

---

## PR 5: bidder export web

### Task 7: Bidder privacy page (download card)

**Files:**
- Create: `web/src/routes/bidder/privacy/+page.svelte`, `+page.ts` (`export const ssr = false;`), `bidder-privacy-page.spec.ts`
- Modify: `web/src/lib/bidder/bidder-api.ts` (+ spec): add `exportData(): Promise<Response>` sending `X-Bidder-Token` from the store; add link in `web/src/routes/bidder/bids/+page.svelte` footer.
- Create (if PR 4 not merged): `web/src/lib/privacy/download-json.ts` as in Task 6.

- [ ] **Step 1:** Specs: `when signed out` -> `BidderGate` sign-in state shown; `when signed in and clicked` -> download triggered; `when the API answers 401` -> token cleared and gate shows expired.
- [ ] **Step 2:** FAIL, implement, PASS. `npm run verify:fast`; commit `feat(web): add bidder data export page`.

---

## PR 6: deletion schema and contract

### Task 8: Prisma schema + migration + drift check

**Files:**
- Modify: `prisma/schema.prisma` (per spec 6.6)
- Create: `prisma/migrations/20270101100000_add_account_deletion/migration.sql`

**Interfaces:** Produces models `AthleteDeletionRequest`, `BidderDeletionRequest` with fields `id, <actor>Id, tokenHash @unique, tokenExpiresAt, confirmedAt?, scheduledFor?, cancelledAt?, executedAt?, createdAt`; `anonymizedAt` on `Athlete` and `Bidder`; indexes `(<actor>Id)`, `(scheduledFor)`.

- [ ] **Step 1:** Edit schema. Run `docker compose up -d postgres`, create shadow db, run the README drift command BEFORE writing the migration; expected output: only the new columns/tables DDL. Save it as the migration SQL.
- [ ] **Step 2:** Re-run the drift command; expected `-- This is an empty migration.` Confirm no `DROP INDEX bid_one_leading_per_auction`, no CHECK removal, trigger `bidders_bump_token_version` intact (`grep -c` on output).
- [ ] **Step 3:** `npx prisma generate`; `npm run typecheck`; `npm run test:integration` (existing trigger spec still passes).
- [ ] **Step 4:** Commit `feat(privacy): add account deletion schema`. Paste both drift outputs in the PR description.

### Task 9: Brands, shared contract, env, error filter

**Files:**
- Create: `src/common/account-deletion-token-hash.ts` (+ `.spec.ts`), `src/common/account-deletion-token.ts` (+ spec; `createAccountDeletionToken(): { token: string; hash: AccountDeletionTokenHash }`, `hashAccountDeletionToken(raw: string): AccountDeletionTokenHash`), `shared/src/account-deletion.ts` (+ spec)
- Modify: `src/common/ids.ts` (`DeletionRequestId` + `deletionRequestId()`; `ids.spec.ts`), `src/common/domain-error.ts` (add `AccountDeletionBlockedError extends ConflictError` with `readonly blockers: readonly string[]`), `src/common/domain-error.filter.ts` (+ spec: include `blockers` in body when present), `src/config/env.validation.ts` (+ spec: `ACCOUNT_DELETION_ENABLED` boolean default false, `ACCOUNT_DELETION_GRACE_DAYS` int min 1 default 14, `ACCOUNT_DELETION_TOKEN_TTL_SECONDS` default 86_400 min 60), `.env.example`, `src/notifications/notifier.ts` (add kinds `account_deletion_confirm`, `account_deletion_scheduled`, `account_deletion_cancelled`, `account_deletion_executed_notice` is NOT added: no mail after anonymization since the address is gone)

**Interfaces:**
- Produces shared: `ACCOUNT_DELETION_REQUESTED_STATUS = 'account_deletion_requested'`, `ACCOUNT_DELETION_TOKEN_INVALID`, `ACCOUNT_DELETION_BLOCKED`, `type DeletionBlocker = 'athlete_banned' | 'auction_open' | 'auction_unsettled' | 'payout_pending' | 'dispute_open' | 'bid_leading' | 'hold_active'`, `type DeletionStatusJson = { state: 'none' | 'pending_confirmation' | 'scheduled'; scheduledFor: string | null; blockers: DeletionBlocker[] }`.

- [ ] **Step 1:** Write specs (hash shape 64 lowercase hex; filter `when the error carries blockers` includes them, `when it does not` body unchanged; env defaults).
- [ ] **Step 2:** FAIL; implement; PASS; `npm run verify:fast`.
- [ ] **Step 3:** Commit `feat(privacy): add account deletion contract and config`.

---

## PR 7a: athlete deletion request, confirm, cancel, status

Module `src/athlete-deletion/` with `athlete-deletion.module.ts`, `athlete-deletion.controller.ts`, `athlete-deletion.service.ts` (thin delegates), usecases below. Messages in `athlete-deletion-messages.ts`.

### Task 10: Athlete deletion blockers usecase

**Files:** `src/athlete-deletion/usecases/find-athlete-blockers/find-athlete-blockers.{usecase,usecase.db,module}.ts` + specs + `.usecase.int.spec.ts`

**Interfaces:** `FindAthleteBlockersUsecase.execute(athleteId: AthleteId): Promise<DeletionBlocker[]>`; db `FindAthleteBlockersUsecaseDb.readFacts(athleteId): Promise<AthleteBlockerFacts>` returning raw booleans/counts: `isBanned`, `openAuctionCount`, `unsettledAuctionCount`, `pendingPayoutCount`, `openDisputeCount`. Rule mapping lives in the usecase (spec A7).

- [ ] **Step 1:** Usecase spec, one `describe` per blocker and one for `when no facts are set` -> `[]`; order stable.
- [ ] **Step 2:** Int spec: one auction per `AuctionOutcome` enum value x `AuctionStatus`; assert expected blockers for each (guards against future enum additions: a test enumerates `Object.values(AuctionOutcome)` and fails if a value is not classified terminal or unsettled in a const map in the usecase).
- [ ] **Step 3:** FAIL, implement, PASS, commit `feat(privacy): add athlete deletion blockers`.

### Task 11: Request usecase

**Files:** `usecases/request-athlete-deletion/request-athlete-deletion.{usecase,usecase.db,module}.ts` + specs + int spec

**Interfaces:**
- Consumes: `FindAthleteBlockersUsecase`, `Notifier`, `createAccountDeletionToken`, `AuthConfig.webBaseUrl`, env TTL.
- Produces: `execute(athleteId: AthleteId): Promise<{ status: typeof ACCOUNT_DELETION_REQUESTED_STATUS }>`; db `issueRequest(input: { athleteId; tokenHash: AccountDeletionTokenHash; tokenExpiresAt: Date }): Promise<{ outcome: 'issued'; id: DeletionRequestId } | { outcome: 'already_active' }>` (transaction: check active row, else insert), `findLatestCreatedAt(athleteId): Promise<Date | null>`.

- [ ] **Step 1:** Spec conditions: `when blockers exist` -> throws `AccountDeletionBlockedError('account_deletion_blocked', blockers)` and warns with ids; `when an active request exists` -> `ConflictError('account_deletion_already_requested')`; `when within 60 s cooldown` -> silent success without new token (status response identical); `when eligible` -> token stored hashed, mail kind `account_deletion_confirm`, idempotency key `account_deletion_confirm:<id>`, link `${webBaseUrl}/account/privacy/confirm-deletion?token=<raw>`, mail failure only logged (background send as in `PasswordResetService.sendInBackground`); athlete missing -> `NotFoundError('athlete_not_found')`.
- [ ] **Step 2:** Int spec for the `already_active` race (two concurrent issues: exactly one `issued`).
- [ ] **Step 3:** FAIL, implement, PASS, commit `feat(privacy): add athlete deletion request`.

### Task 12: Confirm and cancel usecases

**Files:** `usecases/confirm-athlete-deletion/...`, `usecases/cancel-athlete-deletion/...` (each usecase, db, module, specs, int)

**Interfaces:**
- Confirm: `execute(rawToken: string): Promise<void>`; db `consume(input: { tokenHash; now: Date; scheduledFor: Date }): Promise<{ outcome: 'confirmed'; athleteId: AthleteId } | { outcome: 'invalid' }>` using guarded `updateMany` (`confirmedAt: null, cancelledAt: null, tokenExpiresAt > now`), count must be 1. The usecase checks blockers BEFORE consuming (lookup by token hash, then consume); a blocker appearing between the two is caught by the executor's re-check (A11). Mail `account_deletion_scheduled` with scheduled date and cancel instructions (`/account/privacy`).
- Cancel: `execute(athleteId: AthleteId): Promise<void>`; db `cancelActive(athleteId): Promise<number>`; 0 -> `NotFoundError('account_deletion_not_found')`; sends `account_deletion_cancelled`.

- [ ] **Step 1:** Specs: confirm `when token unknown`, `when expired`, `when already used`, `when blockers exist` (no consume), `when valid` (scheduledFor = now + grace days, mail sent), `when two confirms race` (int: exactly one wins). Cancel `when none active`, `when scheduled`, `when only pending confirmation`.
- [ ] **Step 2:** FAIL, implement, PASS, commit `feat(privacy): add athlete deletion confirm and cancel`.

### Task 13: Status service, controller, wiring

**Files:** `athlete-deletion.service.ts` (+spec), `athlete-deletion.controller.ts` (+spec), `athlete-deletion.module.ts`, DTO `dto/confirm-account-deletion.dto.ts` (+spec: `token` string, non-empty, max 256, same as `password-reset-confirm.dto.ts`); modify `src/app.module.ts`.

**Interfaces (HTTP):**
- `GET /athletes/me/deletion` (JwtAuthGuard, no-store) -> `DeletionStatusJson`
- `POST /athletes/me/deletion` (JwtAuthGuard, 202, throttle 3/60_000) -> `{ status }`
- `DELETE /athletes/me/deletion` (JwtAuthGuard, 204, throttle 10/60_000)
- `POST /auth/account-deletion/confirm` (no guard, 204, no-store, throttle 10/60_000); lives in a second small controller `AccountDeletionConfirmController` under the `auth` prefix to keep `AuthController` untouched.
- Status db read: `findActive(athleteId)` in a `get-athlete-deletion-status` usecase combined with blockers.

- [ ] **Step 1:** Controller specs assert guards, throttles, status codes via reflection metadata (pattern: `auth.controller.spec.ts`); service spec delegation.
- [ ] **Step 2:** FAIL, implement, PASS. `npm run verify`. Commit `feat(privacy): add athlete deletion endpoints`.

---

## PR 7b: athlete anonymization, executor, public filter

### Task 14: Anonymize athlete usecase

**Files:** `usecases/anonymize-athlete/anonymize-athlete.{usecase,usecase.db,module}.ts` + specs + int spec

**Interfaces:**
- Consumes: `FindAthleteBlockersUsecase`, `DocumentStorage.delete`, `PasswordHasher.hash` (unusable password), `randomBytes`-based helper `unusableSecret()` in the usecase.
- Produces: `execute(input: { requestId: DeletionRequestId; athleteId: AthleteId; now: Date }): Promise<'anonymized' | 'blocked' | 'already_done'>`; db `collectFileKeys(athleteId): Promise<StorageKey[]>` (brands applied here via `documentKey()`, `resultProofKey()`, `sponsorshipProofKey()`), `anonymizeInTransaction(input): Promise<void>` performing A3 and A6 in one `$transaction`: update athlete; `zoneFloorPrice.deleteMany`; delete `emailVerificationToken`, `passwordResetToken`, `refreshToken` for the athlete; update race entries (`bibNumber`, `verificationDocumentKey`, `verificationRejectionReason` -> null); update race results (`proofPhotoKey` is NOT NULL in schema: set to the sentinel `'deleted'` only if the column stays non-null, otherwise make it nullable in PR 6 migration - decision in Task 8, default: make `proof_photo_key` and `media_key` nullable there and adjust their readers; list readers via `grep -rn "proofPhotoKey\|mediaKey" src`); set `anonymizedAt`, request `executedAt`.

- [ ] **Step 1:** Spec: `when blockers exist` -> `'blocked'`, nothing written, warn; `when already anonymized` -> `'already_done'`; `when eligible` -> db transaction called once then storage delete per key; `when a storage delete throws` -> still `'anonymized'`, error logged with key, remaining keys still attempted; ordering test: storage delete never called before the transaction resolves.
- [ ] **Step 2:** Int spec on real Postgres: seed athlete with entry (bib, doc), result, auction, bid, escrow, dispute, strike, floor prices, refresh token. After execute: athlete email matches `deleted-<id>@deleted.invalid`, name `Deleted athlete`; auction/bid/escrow/dispute/strike rows byte-identical to before (snapshot compare of money columns); tokens gone; same original email can sign up again; login with old password fails.
- [ ] **Step 3:** FAIL, implement, PASS, commit `feat(privacy): add athlete anonymization`.

### Task 15: Guard anonymized athletes and hide from public surface

**Files:**
- Modify: `src/athletes/athlete.db.ts` + `athlete.service.ts` (`getById` rejects `anonymizedAt != null` with `UnauthorizedError('invalid_token')`, warn), `src/auth/auth.service.ts` login path (anonymized never matches; assert in spec), `src/public-athletes/public-athletes.db.ts`, `src/public-athletes/search/athlete-search.db.ts`, `src/public-auctions` mapper for athlete name (shows `Deleted athlete` automatically from the overwritten name; add a spec asserting it), each with specs.
- Modify: Task 3's export db `where` to include `anonymizedAt: null`.

**Interfaces:** consumes `Athlete.anonymizedAt`; produces 404 `athlete_not_found` on public profile/search for anonymized athletes.

- [ ] **Step 1:** Specs per file: `when the athlete is anonymized` -> excluded/404/401.
- [ ] **Step 2:** FAIL, implement, PASS; run full `npm test` and integration suite for public-athletes.
- [ ] **Step 3:** Commit `feat(privacy): hide anonymized athletes`.

### Task 16: Executor task

**Files:** `src/account-deletion/account-deletion.{module,service,task}.ts` + specs (modelled on `src/token-purge/*`; shared by both actors, so it lives in its own module importing both anonymize modules; in PR 7b it wires athletes only and PR 8 adds bidders)

**Interfaces:** `AccountDeletionService.runDue(now: Date): Promise<{ anonymized: number; blocked: number; failed: number }>`; db `findDueAthleteRequests(now: Date, limit: number): Promise<Array<{ id: DeletionRequestId; athleteId: AthleteId }>>` (`confirmedAt not null, cancelledAt null, executedAt null, scheduledFor <= now`, ordered by scheduledFor, take 50). Task: `@Cron('47 3 * * *')`, `running` flag, gated by `ACCOUNT_DELETION_ENABLED`, errors logged `account_deletion_error`, per-request try/catch so one failure does not stop the batch.

- [ ] **Step 1:** Specs: `when disabled` -> no calls; `when already running` -> skip; `when one request throws` -> others still processed and failed counted; `when usecase returns blocked` -> counted, warn with athlete id.
- [ ] **Step 2:** FAIL, implement, PASS; check `src/job-health` for a registration pattern (`grep -n "token-purge\|TokenPurge" src/job-health -r`) and register if one exists; `npm run verify`. Commit `feat(privacy): add scheduled account anonymization`.

---

## PR 8: bidder deletion API

### Task 17: Bidder blockers, request, confirm, cancel, status

**Files:** `src/bidder-deletion/` mirroring Tasks 10 to 13 with usecases `find-bidder-blockers`, `request-bidder-deletion`, `confirm-bidder-deletion`, `cancel-bidder-deletion`, `get-bidder-deletion-status`.

**Interfaces (HTTP, bidder auth via `BidderAuthenticator`, header `X-Bidder-Token`):**
- `GET /bidders/me/deletion`, `POST /bidders/me/deletion` (202, 3/60_000), `DELETE /bidders/me/deletion` (204)
- `POST /bidders/deletion/confirm` body `{ token }` (no bidder token, 204, 10/60_000)
- Blocker facts db: `leadingOpenBidCount`, `unsettledAuctionCount` (winning bid on CLOSED auction in an unsettled outcome), `activeHoldCount` (escrow AUTHORIZED per `stripePaymentIntentId` with no CAPTURED/VOIDED/REFUNDED row for the same intent), `openDisputeCount` (`raisedBy = bidderId`, OPEN/ARBITRATION).
- Confirm link `${webBaseUrl}/bidder/privacy/confirm-deletion?token=`; `webBaseUrl` from `BidderRecoveryConfig` or `AuthConfig` (use whichever the recovery messages use: check `bidder-recovery-messages.ts`).

- [ ] **Step 1:** Repeat the test conditions of Tasks 10 to 13 adapted per actor; int spec for hold logic: AUTHORIZED only -> `hold_active`; AUTHORIZED+CAPTURED -> none; AUTHORIZED+VOIDED -> none.
- [ ] **Step 2:** FAIL, implement, PASS, commit in two commits: `feat(privacy): add bidder deletion blockers and request` and `feat(privacy): add bidder deletion confirm and cancel`.

### Task 18: Anonymize bidder usecase + executor wiring

**Files:** `src/bidder-deletion/usecases/anonymize-bidder/anonymize-bidder.{usecase,usecase.db,module}.ts` + specs + int spec; modify `account-deletion.service.ts` (+spec) to process bidder requests.

**Interfaces:** `execute(input: { requestId: DeletionRequestId; bidderId: BidderId; now: Date }): Promise<'anonymized' | 'blocked' | 'already_done'>`; db `anonymizeInTransaction`: update bidder (`email`, `cardBrand`, `cardLast4`, `defaultPaymentMethodId` -> null, `tokenVersion: { increment: 1 }`, `anonymizedAt`), `bidderRecoveryToken.deleteMany`, request `executedAt`.

- [ ] **Step 1:** Specs + int: old bidder token rejected afterwards (`BidderAuthenticator.authenticate` throws `UnauthorizedError`); bids/escrow rows unchanged; trigger plus explicit increment do not double-fail (version increases by at least 1); a recovery request for the old email creates no token; same email can bid again as a new bidder row.
- [ ] **Step 2:** FAIL, implement, PASS, `npm run verify`. Commit `feat(privacy): add bidder anonymization`.

---

## PR 9: athlete deletion web

### Task 19: Athlete deletion UI

**Files:**
- Modify: `web/src/lib/privacy/privacy-api.ts` (+spec): `getDeletion()`, `requestDeletion()`, `cancelDeletion()`, `confirmDeletion(token)` (confirm through BFF)
- Create: `web/src/lib/privacy/blocker-copy.ts` (+spec: every `DeletionBlocker` has copy; test enumerates the union via a const array exported from `shared/src/account-deletion.ts`), `web/src/lib/privacy/DeletionCard.svelte` (+spec), `web/src/routes/account/privacy/confirm-deletion/+page.svelte` (+spec), `web/src/routes/session/account-deletion/confirm/+server.ts` (+ `server.spec.ts`, pattern `session/password-reset/confirm`)
- Modify: `web/src/routes/account/privacy/+page.svelte` to mount `DeletionCard`.

- [ ] **Step 1:** Specs by state: `when state is none and no blockers` -> button enabled, confirm dialog text mentions "anonymized" and the 14 days; `when blockers exist` -> button disabled, list from `blocker-copy`; `when 409 account_deletion_blocked on request` -> shows returned blockers; `when pending_confirmation` -> "check your email" text; `when scheduled` -> date and "Cancel deletion" button; confirm page `when token valid` / `when invalid` (`account_deletion_token_invalid` copy) / `when no token in URL`.
- [ ] **Step 2:** FAIL, implement (use `ui-classes.ts`, a11y: `role="alert"`, 44px targets like existing buttons), PASS, `npm run verify:fast`. Commit `feat(web): add athlete account deletion ui`.

---

## PR 10: bidder deletion web

### Task 20: Bidder deletion UI

**Files:** `web/src/lib/bidder/bidder-api.ts` (+spec) add `getDeletion/requestDeletion/cancelDeletion/confirmDeletion`; reuse `DeletionCard.svelte` by making its api a prop (`Pick<PrivacyApi, ...>` interface in `privacy-api.ts`); create `web/src/routes/bidder/privacy/confirm-deletion/+page.svelte` + `+page.ts` (`ssr = false`) + spec; modify `web/src/routes/bidder/privacy/+page.svelte`.

- [ ] **Step 1:** Specs as Task 19 plus `when the bidder token expired` -> gate with recovery form; after confirm success clear nothing (token still valid until execution).
- [ ] **Step 2:** FAIL, implement, PASS, `npm run verify`. Commit `feat(web): add bidder account deletion ui`.

---

## Final checks per PR

- [ ] `npm run verify` green; `npm run test:integration` green with local Postgres.
- [ ] Stage, do not commit the last tranche: tell the user it is staged and to run `/crit`.
- [ ] PR title conventional; description lists A1 to A14 (PR 1 and PR 6 at least) and open decisions D1 to D6 for approval.
- [ ] Move the Linear ticket to In Progress on start, In Review only when staged.

## Self-review (spec coverage)

- Export athlete/bidder (6.1): Tasks 2 to 7. Throttle, attachment headers, allow-list contract: Tasks 3, 5.
- Deletion state machine and endpoints (6.2): Tasks 10 to 13, 17. 409 blockers body: Task 9 filter.
- Anonymization A3/A4/A5/A6, session revocation, file deletion: Tasks 14, 18. Access-token stale window (D5): Task 15 guard on `getById`; full fix deferred F4.
- Public surface filter: Task 15.
- Scheduler (6.4): Tasks 16, 18.
- Stripe (6.5): documented in Task 1 and F2.
- Migration + drift check (6.6): Task 8.
- Web (6.7): Tasks 6, 7, 19, 20.
- Retention job for active accounts (A8): documented Task 1, deferred F1.
- Known plan risk: Task 14 may require making `proof_photo_key` / `media_key` nullable; resolve in Task 8 before merging PR 6 (adds about 40 lines and touches readers).

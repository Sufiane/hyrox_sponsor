# HYR-14: Athlete Email Verification, Connect Gating & Stripe Connect Payouts — Design Spec

Status: Approved (2026-12-06 — Q1–Q9 confirmed with recommended defaults + 9-slice stacked PR plan).
Ticket: Linear HYR-14.
Date: 2026-12-06.
Plan: `docs/plans/2026-12-06-hyr-14-payouts-and-email-verification.md`.
Depends on:
- HYR-3 (athlete auth: `src/auth/`, `src/athletes/`)
- HYR-1 / HYR-48..50 (Stripe Connect platform setup, `ConnectService`, `/account/payouts`)
- HYR-12 (auction settlement: `CAPTURED` `EscrowTransaction` on `WON` bid, `AWAITING_PROOF`, `proofDeadlineAt`)
- HYR-68 (`Notifier` port and `LoggingNotifierAdapter` in `src/notifications/`)
- HYR-28 (staff proof review: `PROOF_APPROVED` outcome in `AuctionOutcome`)

Owned elsewhere (explicitly out of scope):
- Proof expiry auto-refund (`AWAITING_PROOF` expired -> `REFUNDED` + `EscrowTransaction.REFUNDED`): HYR-15.
- Disputes and arbitration refunds (`DISPUTED` -> `RESOLVED_REFUND` / `RESOLVED_UPHELD`): HYR-19.
- Password reset flow for athletes: separate follow-up ticket.
- HYR-25 alerting rules (monitoring dashboard / alert thresholds documented here as inputs).

---

## 1. Context (what exists in the codebase today)

Verified directly in the repository:

- **Auth (`src/auth/`, `src/athletes/`)**:
  - `Athlete` (`prisma/schema.prisma`) has `email` (unique), `passwordHash`, `isAdult`, `adultAttestedAt`, `tosAcceptedAt`, `tosVersion`, `trustScore`, `strikeCount`, `isBanned`, `lifetimeSponsorshipCents` (default `0`), `stripeConnectAccountId`, `stripeConnectDetailsSubmitted`, `stripeConnectPayoutsEnabled`, `stripeConnectRequirementsDue`, `stripeConnectSyncedAt`. There is **no** `emailVerifiedAt` column and no verification token table.
  - `POST /auth/signup` creates the athlete (`AthleteService.register` -> `AthleteDb.create`), immediately issues access + refresh tokens (`201 { athlete, accessToken, refreshToken, expiresIn }`), and throws `400 email_already_registered` on duplicate email (account enumeration tradeoff noted in `docs/specs/2026-10-01-athlete-auth-design.md` section 6.2).
  - `PublicAthlete` (`src/athletes/public-athlete.ts`) returns `{ id, name, email, isAdult }`.
  - Web (`web/src/routes/signup/`, `web/src/routes/session/signup/+server.ts`, `web/src/lib/auth/session.svelte.ts`) expects `signup` to return `201` with tokens and sets the `hyrox_refresh` httpOnly cookie.
- **Notifications (`src/notifications/`)**:
  - `Notifier` abstract port (`src/notifications/notifier.ts`) and `LoggingNotifierAdapter` (`src/notifications/logging-notifier.adapter.ts`) already exist from HYR-68 (`OutboundMessage { kind, to, subject, text, idempotencyKey }`).
  - No real email provider adapter exists yet, and `src/config/env.validation.ts` has no mail or web-base-URL env vars.
- **Connect (`src/connect/`, `web/src/routes/account/payouts/`)**:
  - `ConnectService.loadEligibleAthlete` checks `isBanned` (`403 athlete_banned`) and `isAdult` (`403 athlete_not_adult`). It does **not** check email verification.
  - `connectStatus(athlete)` (`src/connect/connect-status.ts`) returns `READY` when `stripeConnectAccountId != null && stripeConnectDetailsSubmitted && stripeConnectPayoutsEnabled`.
  - `/account/payouts` (`PayoutsPanel.svelte`) fetches `GET /athletes/me/connect/status` and triggers `POST /athletes/me/connect/onboarding-link`.
- **Auctions & Escrow (`src/auctions/`, `src/escrow/`, `src/stripe/`, `src/common/money.ts`)**:
  - Settlement (`SettleAuctionsUsecase`) captures or charges the `WON` bid onto the platform Stripe balance (`CAPTURED` `EscrowTransaction` with `stripePaymentIntentId` and `amountCents`), leaving `Auction.commissionCents = null`.
  - Staff proof review (`ReviewProofUsecase`, HYR-28) atomically sets `SponsorshipProof.reviewStatus = 'APPROVED'` and transitions `Auction.outcome` from `AWAITING_PROOF` to `PROOF_APPROVED`.
  - Nothing in `src/` currently computes commission, creates Stripe Transfers, transitions `PROOF_APPROVED -> COMPLETED`, or increments `Athlete.lifetimeSponsorshipCents`.
  - `src/common/money.ts` already defines `Cents`, `cents()`, `addCents()`, `percentOfCents()` (`Math.floor` placeholder, flagged in core spec line 313 as deferred to HYR-14), and `ceilPercentOfCents()`.

---

## 2. Scope

In scope:
1. **Email provider integration**: real email adapter behind the existing `Notifier` port (recommended: Resend REST API via `fetch`, selectable via `MAIL_PROVIDER=log|resend`), plus boot-validated `MAIL_*` and `WEB_BASE_URL` env config.
2. **Athlete email verification & signup enumeration fix**:
   - `Athlete.emailVerifiedAt` + `EmailVerificationToken` table.
   - `POST /auth/signup` non-enumerating `202` flow + `POST /auth/verify-email` + `POST /auth/verification-email/resend` + `POST /auth/login` verification gate (recommended; see Q2 for alternative).
   - `PublicAthlete.emailVerified` flag.
3. **Connect gating**: block `POST /athletes/me/connect/onboarding-link` (`403 email_not_verified`) when `emailVerifiedAt == null`.
4. **Commission & Payouts (`PROOF_APPROVED -> COMPLETED`)**:
   - Commission calculation: 15% of captured winning bid, $5 (`500` cents) flat minimum.
   - `StripeGateway.createTransfer` + `findTransferForAuction` using `source_transaction` (captured PI's `latest_charge`) and deterministic idempotency keys.
   - `PayoutAuctionsUsecase` + `PayoutAuctionsUsecaseDb` wired into `AuctionService.runLifecycleTick(now)`, gating payouts on `emailVerifiedAt != null`, `!isBanned` (recommended; see Q7), and Connect `READY`.
   - Atomic `PROOF_APPROVED -> COMPLETED` transition storing `commissionCents`, `stripeTransferId`, `paidOutAt`, and incrementing `Athlete.lifetimeSponsorshipCents`, plus post-commit `'payout_sent_athlete'` notification.
5. **Web routes & UX**: update signup/login flows for email verification, add `/verify-email` route, and surface `email_not_verified` on `/account/payouts`.

Out of scope (separate tickets):
- Refunds (`AWAITING_PROOF` expiry -> HYR-15; `DISPUTED` -> HYR-19).
- Athlete password reset (separate ticket).
- Outbox / at-least-once email delivery queue & bounce webhooks (HYR-68 follow-up).
- Reminder emails for `PROOF_APPROVED` auctions blocked on unverified email or incomplete Connect onboarding (follow-up).
- Copy review / HTML email templates (HYR-68 follow-up).

---

## 3. Part 1 — Email Provider Integration

### 3.1 Port extension (`src/notifications/notifier.ts`)

Add three kinds to `NotificationKind`:
- `'athlete_email_verification'`
- `'athlete_signup_duplicate_notice'`
- `'payout_sent_athlete'`

`Notifier` signature (`send(message: OutboundMessage): Promise<void>`) and `LoggingNotifierAdapter` remain unchanged.

### 3.2 Provider adapter & config (recommended: Resend over `fetch`)

- New env vars in `src/config/env.validation.ts` (validated at boot, fail-closed `env_invalid`):
  - `MAIL_PROVIDER`: `'log' | 'resend'` (default `'log'` in `.env.example` for local dev; recommended `'resend'` in deployed environments).
  - `WEB_BASE_URL`: URL (`IsUrl({ require_tld: false })`, no trailing slash), e.g. `http://localhost:5173`. Used to build `${WEB_BASE_URL}/verify-email?token=...`.
  - `EMAIL_VERIFICATION_TTL_SECONDS`: positive int, default `86_400` (24 hours).
  - `MAIL_FROM`: required string (email / `"Name <email>"`) whenever `MAIL_PROVIDER !== 'log'`.
  - `MAIL_RESEND_API_KEY`: required string (`re_...`) whenever `MAIL_PROVIDER === 'resend'`.
- New `ResendNotifierAdapter` (`src/notifications/resend-notifier.adapter.ts`):
  - Calls `POST https://api.resend.com/emails` using Node 24 built-in `fetch` with `AbortSignal.timeout(10_000)` (zero new npm dependencies, avoids adding a third-party SDK).
  - Passes `Idempotency-Key: message.idempotencyKey`, `Authorization: Bearer <key>`, `from`, `to: [message.to]`, `subject`, `text`.
  - Throws `Error` (`mail_send_failed`) on non-2xx / network error / timeout without logging the recipient email address (logs kind, key, HTTP status).
- `NotificationsModule` selects `{ provide: Notifier, useClass: ... }` via factory from `ConfigService` (`MAIL_PROVIDER === 'resend' ? ResendNotifierAdapter : LoggingNotifierAdapter`).
- **Alternative (Q1)**: AWS SES (`@aws-sdk/client-sesv2` — AWS SDK is already in `package.json`, though SES requires sandbox exit) or SMTP (`nodemailer`). Swapping later touches only `NotificationsModule` + one adapter file.

---

## 4. Part 2 — Athlete Email Verification, Signup Enumeration Fix & Connect Gate

### 4.1 Schema changes

Additive migration `add_athlete_email_verification`:

1. `athletes` table (`Athlete` model):
   - `emailVerifiedAt DateTime? @map("email_verified_at") @db.Timestamptz(3)` (nullable; existing rows start `null`, no backfill).
2. New `email_verification_tokens` table (`EmailVerificationToken` model):
   - `id String @id @default(cuid())`
   - `athleteId String @map("athlete_id")` (FK -> `athletes.id`, `onDelete: Cascade`)
   - `tokenHash String @unique @map("token_hash")` (SHA-256 hex, 64 lowercase hex chars, branded `EmailVerificationTokenHash`)
   - `expiresAt DateTime @map("expires_at") @db.Timestamptz(3)`
   - `usedAt DateTime? @map("used_at") @db.Timestamptz(3)`
   - `createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)`
   - `@@index([athleteId])`

Branded scalar:
- `src/common/email-verification-token-hash.ts`: `EmailVerificationTokenHash` + `emailVerificationTokenHash(raw)` (64 lowercase hex chars, throws `InvalidValueError('email_verification_token_hash_invalid')`). Separate brand from `RefreshTokenHash` so token hashes cannot be confused at compile time.

### 4.2 Signup enumeration fix & verification flow (Recommended: Mode E1 — Verification-first)

#### Why Mode E1 is recommended over allowing unverified login (Mode E2)

To fix `400 email_already_registered` enumeration, `POST /auth/signup` **must** return the exact same HTTP status and body shape (`202 { status: 'verification_pending' }`, no tokens, no `athlete` id) whether the email is new or already registered. Returning tokens on a new email and omitting them on an existing email still leaks account existence.

Once `signup` no longer returns tokens, consider what happens if an attacker pre-registers `victim@example.com` with `attacker_password`:
- **Under Mode E1 (Recommended)**: Login requires `emailVerifiedAt != null` (`403 email_not_verified` checked *after* password verification). When the real owner later signs up with `victim@example.com` + `real_password`, the existing unverified row's `name`, `passwordHash`, `adultAttestedAt`, `tosAcceptedAt`, `tosVersion` are overwritten, prior unused verification tokens are invalidated, and a fresh link is emailed. Only the owner of `victim@example.com` can click the link and activate the account; the attacker can never log in and cannot squat the email.
- **Under Mode E2 (Alternative — allow unverified login)**: You cannot safely overwrite `passwordHash` on duplicate signup if an unverified user is allowed to log in (session hijacking). That leaves `victim@example.com` permanently blocked from signing up until a password-reset flow is built.

#### Endpoint contracts

| Route | Auth | Throttle | Request | Response |
|---|---|---|---|---|
| `POST /auth/signup` | none | 10/min/IP | `{ name, email, password, adultAttested: true, tosVersion }` | `202` `{ status: 'verification_pending' }` |
| `POST /auth/verify-email` | none | 10/min/IP | `{ token: string }` | `204` (recommended; see Q3) |
| `POST /auth/verification-email/resend` | none | 3/min/IP | `{ email: string }` | `202` `{ status: 'verification_pending' }` |
| `POST /auth/login` | none | 10/min/IP | `{ email, password }` | `200` `{ athlete, accessToken, refreshToken, expiresIn }` or `403 email_not_verified` |
| `GET /auth/me` | athlete JWT | default | — | `200` `{ id, name, email, isAdult, emailVerified }` |

#### Step-by-step behaviour

1. **`POST /auth/signup`**:
   - Validate DTO, `adultAttested === true` (`400 adult_attestation_required`), `tosVersion === CURRENT_TOS_VERSION` (`400 tos_version_mismatch` / `tos_acceptance_required`), and `normalizeEmail(input.email)` (`400 email_invalid`). None of these leak email existence.
   - Hash `input.password` with `PasswordHasher.hash` **before** checking/writing the DB (constant-cost argon2id work regardless of whether the email already exists).
   - Call `AthleteDb.upsertPendingRegistration(...)`:
     - If email does not exist -> insert `Athlete` with `emailVerifiedAt = null` -> outcome `'created'`.
     - If email exists and `emailVerifiedAt == null` -> update `name`, `passwordHash`, `adultAttestedAt`, `tosAcceptedAt`, `tosVersion` (`WHERE email = :email AND email_verified_at IS NULL`) -> outcome `'pending_updated'`.
     - If email exists and `emailVerifiedAt != null` -> no-op on `Athlete` -> outcome `'already_verified'`.
   - If `'created'` or `'pending_updated'`:
     - In a DB transaction on `EmailVerificationTokenDb`: mark any prior `usedAt == null` tokens for `athleteId` as `usedAt = now` (invalidating older links), insert new token hash (`32` random bytes `base64url` -> `sha256` hex, `expiresAt = now + EMAIL_VERIFICATION_TTL_SECONDS`).
     - Send `'athlete_email_verification'` email via `Notifier` containing `${WEB_BASE_URL}/verify-email?token=${rawToken}` (idempotencyKey `verify-email:${tokenRecord.id}`).
   - If `'already_verified'`:
     - Send `'athlete_signup_duplicate_notice'` email via `Notifier` (`idempotencyKey: signup-dup:${athleteId}:${minuteBucket}` or uuid) informing the owner someone tried to register their email and they should sign in.
   - Note on failure isolation: if `Notifier.send` throws during signup, log `error` (no email address in log) and throw `502` or let signup fail? Wait: if signup returns `202` when email failed to send, the user thinks an email is coming and can never verify! Because email delivery is critical here, let `Notifier.send` errors propagate (500/502) or retry via resend — unlike settlement notifications, failed verification email on signup must not silently report success.
   - Return `202 { status: 'verification_pending' }`.

2. **`POST /auth/verify-email`**:
   - DTO validates `token` (non-empty string, max 255).
   - Compute `hash = hashVerificationToken(token)`.
   - Look up token + athlete status; verify inside `$transaction`:
     - Update `email_verification_tokens` `WHERE token_hash = :hash AND used_at IS NULL AND expires_at > :now` setting `used_at = :now`.
     - If `count !== 1`: throw `400 verification_token_invalid` (uniform code for unknown, expired, or already-used tokens).
     - Check `athlete.isBanned`: if banned, roll back / throw `403 athlete_banned` (or consume token and refuse login; actually rolling back or refusing `403 athlete_banned` keeps consistency).
     - Update `athletes` `WHERE id = :athleteId AND email_verified_at IS NULL` setting `email_verified_at = :now` (safe if already verified).
   - Return `204 No Content` with `Cache-Control: no-store`.

3. **`POST /auth/verification-email/resend`**:
   - Normalizes email (`400 email_invalid`).
   - Looks up athlete by email.
   - Only if `athlete != null && athlete.emailVerifiedAt == null && !athlete.isBanned`:
     - Cooldown check: if the latest token's `createdAt > now - 60_000`, skip sending (still return `202` so bots cannot probe or spam).
     - Otherwise invalidate prior unused tokens, create new token, send `'athlete_email_verification'`.
   - Always return `202 { status: 'verification_pending' }`.

4. **`POST /auth/login`**:
   - Unchanged email lookup + dummy hash verify + `athlete.passwordHash` check (`401 invalid_credentials`).
   - Unchanged `athlete.isBanned` check (`403 athlete_banned`).
   - **New check (Mode E1)**: if `athlete.emailVerifiedAt == null`, log `warn` and throw `ForbiddenException('email_not_verified')` (`403`). Checked *after* password match so wrong-password probes cannot enumerate unverified emails.

5. **`POST /auth/refresh`**:
   - Existing ban check stays; also check `athlete.emailVerifiedAt == null` -> `403 email_not_verified` (in case a pre-migration unverified athlete holds an old refresh token).

6. **`GET /auth/me` & `PublicAthlete`**:
   - `PublicAthlete` gains `emailVerified: boolean` (`athlete.emailVerifiedAt != null`).

### 4.3 Connect onboarding gate (`src/connect/`)

In `ConnectService.loadEligibleAthlete(athleteId)`:
- After `isBanned` (`403 athlete_banned`) and `isAdult` (`403 athlete_not_adult`), check:
  ```ts
  if (athlete.emailVerifiedAt == null) {
    this.logger.warn(`Athlete ${athleteId} has not verified their email and cannot start Connect onboarding`);
    throw new ForbiddenError('email_not_verified');
  }
  ```
- This protects `POST /athletes/me/connect/onboarding-link` even if Mode E2 is chosen, or as defense-in-depth under Mode E1 (e.g. pre-migration rows).
- `GET /athletes/me/connect/status` keeps `{ status, requirementsDue }` (or optionally adds `emailVerified: boolean`; the frontend already gets `emailVerified` from `GET /auth/me` via `session.athlete`, and `PayoutsPanel` handles `403 email_not_verified` in `connect-errors.ts`).

---

## 5. Part 3 — Commission, Stripe Transfer & Payouts (`PROOF_APPROVED -> COMPLETED`)

### 5.1 Commission calculation

Per `docs/specs/2026-09-28-core-data-model-design.md` section 2:
- **Rate**: 15% of the captured winning bid amount (`grossAmountCents`).
- **Minimum**: $5.00 (`500` cents) flat minimum.
- **Rounding rule** (deferred to HYR-14 in core spec line 313):
  - Recommended: **half-up integer rounding (`Math.round((grossAmountCents * 15) / 100)`)** via a new `roundPercentOfCents` helper in `src/common/money.ts` (keeping `percentOfCents` / `ceilPercentOfCents` intact so existing tests do not break).
  - Alternative: `Math.floor` (`percentOfCents`, athlete-favoring) or `Math.ceil` (`ceilPercentOfCents`, platform-favoring). Note: for all whole-dollar bids under $100, `15%` is already an exact integer number of cents; rounding only triggers on fractional-dollar bids above $100 (due to 5% increments, e.g. `$110.25`).
- **Formula (`computeCommission(grossAmountCents: Cents)`)**:
  - `rawCommission = roundPercentOfCents(grossAmountCents, 15)`
  - `commissionCents = cents(Math.min(grossAmountCents, Math.max(500, rawCommission)))`
  - `payoutCents = cents(grossAmountCents - commissionCents)`
  - Invariant: `commissionCents + payoutCents === grossAmountCents`, `commissionCents >= min(500, grossAmountCents)`, `payoutCents >= 0`.
  - Examples (floor minimum is `$10.00` = `1000` cents):
    - `$10.00` (`1000`): commission `$5.00` (`500`), payout `$5.00` (`500`).
    - `$33.00` (`3300`): 15% = `495` -> min `$5.00` (`500`), payout `$28.00` (`2800`).
    - `$34.00` (`3400`): 15% = `510`, payout `$28.90` (`2890`).
    - `$100.00` (`10000`): 15% = `1500`, payout `$85.00` (`8500`).
- **Stripe processing fees**: Absorbed by the platform out of `commissionCents`; **not** deducted from the athlete's `payoutCents`. `Auction.processingFeeCents` stays `null` (reserved exclusively for `FORFEITED_FEE`).

### 5.2 Stripe Transfer gateway & adapter (`src/common/stripe-ids.ts`, `src/stripe/`)

1. **Branded ID**:
   - `StripeTransferId` (`tr_...`) + `stripeTransferId(value)` in `src/common/stripe-ids.ts` (throws `InvalidValueError('stripe_transfer_id_invalid')`).

2. **Port (`src/stripe/stripe-gateway.ts`)**:
   ```ts
   export type CreateTransferInput = {
     auctionId: AuctionId;
     bidId: BidId;
     athleteId: AthleteId;
     paymentIntentId: StripePaymentIntentId;
     destinationAccountId: StripeConnectAccountId;
     grossAmountCents: Cents;
     commissionCents: Cents;
     payoutCents: Cents;
   };

   export type TransferCreation =
     | { outcome: 'transferred'; transferId: StripeTransferId }
     | { outcome: 'destination_not_ready'; reason: string };

   abstract createTransfer(input: CreateTransferInput): Promise<TransferCreation>;
   abstract findTransferForAuction(auctionId: AuctionId): Promise<StripeTransferId | null>;
   ```

3. **Adapter (`src/stripe/stripe.adapter.ts`)**:
   - **`createTransfer(input)`**:
     1. Retrieve `input.paymentIntentId` (`this.client.paymentIntents.retrieve(input.paymentIntentId)`).
     2. Assert `intent.status === 'succeeded'` and extract `chargeId` (`typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id ?? null`). If status is not `'succeeded'` or `chargeId == null`, log `error` and throw `StripeUnavailableError` (defers payout and alerts rather than sending unbacked funds).
     3. Call `this.client.transfers.create(...)`:
        ```ts
        {
          amount: input.payoutCents,
          currency: 'usd',
          destination: input.destinationAccountId,
          source_transaction: chargeId,
          transfer_group: `auction:${input.auctionId}`,
          metadata: {
            auctionId: input.auctionId,
            bidId: input.bidId,
            athleteId: input.athleteId,
            grossAmountCents: String(input.grossAmountCents),
            commissionCents: String(input.commissionCents),
          },
        },
        { idempotencyKey: `auction-payout:${input.auctionId}` }
        ```
        Why `source_transaction: chargeId`? Under Separate Charges and Transfers, tying the Transfer to the captured charge allows transfers before pending card funds settle to the platform's available balance (preventing spurious `insufficient_funds` failures) and caps transferability to that charge. (Verify in Stripe test mode during build.)
     4. Return `{ outcome: 'transferred', transferId: this.brandReturnedId('transfer', transfer.id, stripeTransferId) }`.
     5. Error mapping:
        - `StripeInvalidRequestError` targeting destination account / transfers capability (`param === 'destination'` or `code` in `['account_invalid', 'insufficient_capabilities_for_transfer', 'transfers_not_allowed']`) -> log `warn`, return `{ outcome: 'destination_not_ready', reason: code ?? 'destination_not_ready' }`.
        - All other errors -> existing `this.toDomainError('createTransfer', error)` (`StripeUnavailableError` / `StripeMisconfiguredError` / `StripeRejectedError`).
   - **`findTransferForAuction(auctionId)`** (>24h crash recovery):
     - Calls `this.client.transfers.list({ transfer_group: `auction:${auctionId}`, limit: 1 })`.
     - Returns `null` if empty, or `this.brandReturnedId('transfer', data[0].id, stripeTransferId)`.
     - Only called when `payoutAttempts > 1` (i.e. a previous claimed payout crashed or deferred after claiming), so normal happy-path payouts incur zero extra list calls while eliminating the >24h idempotency window double-transfer risk.

### 5.3 Schema changes for Payouts

Additive migration `add_auction_payout_fields`:
- On `Auction` (`auctions` table):
  - `stripeTransferId String? @unique @map("stripe_transfer_id")`
  - `paidOutAt DateTime? @map("paid_out_at") @db.Timestamptz(3)`
  - `payoutClaimedAt DateTime? @map("payout_claimed_at") @db.Timestamptz(3)`
  - `payoutAttempts Int @default(0) @map("payout_attempts")`
- No changes to `EscrowTransactionType` or `EscrowTransaction` (`EscrowTransaction` models PaymentIntent lifecycle; `stripeTransferId` on `Auction` models the single Transfer 1:1 alongside `commissionCents`).

### 5.4 `PayoutAuctionsUsecase` & Scheduler Wiring

New usecase folder `src/auctions/usecases/payout-auctions/`:
- `payout-auctions.usecase.db.ts` (only ORM file in the folder)
- `payout-auctions.usecase.ts` (business logic, no Prisma import)
- `payout-notifier.ts` (post-commit failure-isolated `'payout_sent_athlete'` sender, mirroring `SettlementNotifier`)
- `payout-messages.ts` (pure message formatter for `'payout_sent_athlete'`)
- `payout-auctions.module.ts`

#### Flow per lifecycle tick (`AuctionService.runLifecycleTick`)

Runs as a fourth concurrent branch alongside `materialize -> open`, `close -> settle`, and `resolve` (all states disjoint: `PROOF_APPROVED` is never touched by close, settle, or resolve; HYR-15 expiry only selects `AWAITING_PROOF`):

```ts
const [creation, ending, resolution, payouts] = await Promise.all([
  this.materializeThenOpen(now),
  this.closeThenSettle(now),
  this.guarded('resolve', () => this.resolvePaymentActions.execute(now), NO_RESOLUTIONS),
  this.guarded('payout', () => this.payoutAuctions.execute(now), NO_PAYOUTS),
]);
```

Inside `PayoutAuctionsUsecase.execute(now)`:
1. Page with `processInBatches` over `db.findDue(staleBefore, after, limit)` where:
   - `status = 'CLOSED'`
   - `outcome = 'PROOF_APPROVED'`
   - `OR: [{ payoutClaimedAt: null }, { payoutClaimedAt: { lte: staleBefore } }]` (`PAYOUT_LEASE_MILLIS = 300_000`, 5 min)
   - `raceEntry.athlete`:
     - `emailVerifiedAt: { not: null }`
     - `isBanned: false` (recommended; see Q7)
     - `stripeConnectAccountId: { not: null }`
     - `stripeConnectDetailsSubmitted: true`
     - `stripeConnectPayoutsEnabled: true`
   - Note: `PROOF_APPROVED` auctions whose athlete has not verified email or completed Connect onboarding are **not selected** and incur zero lease writes or Stripe calls. As soon as the athlete verifies email + completes Connect onboarding (`account.updated` sets `stripeConnectPayoutsEnabled = true`), the very next tick (<= 60s) picks up their `PROOF_APPROVED` auction and pays them out automatically.
2. For each `auctionId`:
   - `claimed = await db.claim(auctionId, now, staleBefore)` (CAS `outcome = 'PROOF_APPROVED'`, lease free, same athlete eligibility filter, sets `payoutClaimedAt = now`, increments `payoutAttempts`). If `false`, skip.
   - `payout = await db.loadPayout(auctionId)`:
     - Loads `attempt`, `zone`, `raceName`, `athlete` (`id`, `name`, `email`, `emailVerifiedAt`, `isBanned`, `stripeConnectAccountId`, `stripeConnectPayoutsEnabled`), `wonBid` (`id`, `amountCents`), and the `CAPTURED` `EscrowTransaction` (`stripePaymentIntentId`, `amountCents`).
   - Validate invariants:
     - If `wonBid == null` or `capturedEscrow == null`: log `error`, leave `PROOF_APPROVED` (lease expires in 5 min; surfaces in HYR-25 alerting, never completes without captured funds), increment `totals.deferred`.
     - If `capturedEscrow.amountCents !== wonBid.amountCents`: log `error`, defer (data anomaly).
     - Re-verify athlete eligibility (`emailVerifiedAt != null`, `!isBanned`, Connect `READY`): if changed between `findDue` and `loadPayout`, clear `payoutClaimedAt = null` (do not count as deferred error) and skip.
   - Compute `{ commissionCents, payoutCents } = computeCommission(capturedEscrow.amountCents)`.
   - Transfer step:
     - If `payout.attempt > 1`: check `existingTransferId = await stripe.findTransferForAuction(auctionId)`. If non-null, reuse `existingTransferId` without calling `createTransfer`.
     - Otherwise call `stripe.createTransfer(...)`:
       - On `'destination_not_ready'`: log `error` (`Auction ${auctionId} payout blocked: Connect account ${accountId} not ready (${reason})`), leave lease in place (5-min backoff, surfaces in HYR-25), increment `totals.deferred`.
       - On `'transferred'`: proceed with `transferId`.
   - Atomic DB commit (`db.markCompleted`):
     ```ts
     // Inside prisma.$transaction:
     // 1. CAS Auction: status = 'CLOSED', outcome = 'PROOF_APPROVED'
     //    -> outcome = 'COMPLETED', commissionCents, stripeTransferId, paidOutAt = now, payoutClaimedAt = null
     // 2. If count !== 1 -> return false (another writer won; do NOT increment athlete total)
     // 3. Athlete.update({ where: { id: athleteId }, data: { lifetimeSponsorshipCents: { increment: lifetimeIncrement } } })
     //    -> return true
     ```
     (Where `lifetimeIncrement` is `grossAmountCents` vs `payoutCents` — see Q6!)
   - Post-commit notification:
     - If `moved === true`: `await this.notifier.notify(...)` sending `'payout_sent_athlete'` (never rejects, logs `warn` on failure; contains gross bid, commission, net payout, zone, race, reference `auctionId`).
     - Increment `totals.paidOut += 1`.
   - Any unexpected throw inside `payoutOne`: caught, increments `totals.deferred += 1`, logs `error` (`Auction ${auctionId} payout deferred (attempt ...): ...`), lease expires after 5 minutes for retry.

3. `LifecycleTickResult` and `AuctionSchedulerTask` log line gain `paidOut` and `payoutDeferred`.

---

## 6. Part 4 — Web Changes (`web/`)

Under Recommended Mode E1 + Connect gate:
1. **BFF (`web/src/lib/server/backend-auth.ts`, `session-handlers.ts`)**:
   - `BackendAuth.signup` expects `202` (`{ status: 'verification_pending' }`), returns `{ ok: true, value: { status: 'verification_pending' } }`.
   - `sessionHandlers.signup` proxies to `/auth/signup`, does **not** write the `hyrox_refresh` cookie, and returns `202 { status: 'verification_pending' }`.
   - Add `POST /session/verify-email`? Wait: `POST /auth/verify-email` returns `204` (no refresh token needed!) and `POST /auth/verification-email/resend` returns `202` (no refresh token needed!). However, proxying both through `/session/verify-email` and `/session/resend-verification` (or calling `${VITE_API_BASE_URL}/auth/*` directly) —Wait: remember `README.md` line 325:
     "Auth throttle (HYR-31): the BFF overwrites `X-Forwarded-For` with SvelteKit's `getClientAddress()` on every `/session/*` call, and Nest trusts `TRUST_PROXY_HOPS` hops so the 10/min throttle on `/auth/login|signup|refresh` is per client IP. With hops >= 1, do not expose `/auth/*` publicly on the API ingress."
     **CRITICAL FINDING**: Because `/auth/*` is NOT exposed publicly behind the API ingress (only `/session/*` BFF proxies forward client IP to `/auth/*`), `verify-email` and `resend-verification` **MUST** proxy through SvelteKit BFF routes:
     - `POST /session/verify-email` -> `POST /auth/verify-email`
     - `POST /session/resend-verification` -> `POST /auth/verification-email/resend`
     That keeps `TRUST_PROXY_HOPS` / IP rate-limiting working identically to `/session/login` and `/session/signup`!
2. **Auth UI (`web/src/lib/auth/`, `web/src/routes/signup/`, `web/src/routes/verify-email/`)**:
   - `SessionAthlete` gains `emailVerified: boolean`.
   - `SignupForm.svelte`: on `202`, hides/replaces form with confirmation panel ("Check your email to verify your account" + "Resend verification email" button) instead of logging in / redirecting.
   - `LoginForm.svelte` & `auth-errors.ts`: handle `403 email_not_verified` with a clear message and a "Resend verification email" button (using the email already typed into the login form).
   - New route `web/src/routes/verify-email/+page.svelte`: reads `token` query param, calls `POST /session/verify-email`, shows success ("Email verified. You can now sign in.") with link to `/login`, or error ("This verification link is invalid or has expired.") with an inline resend form.
3. **Connect / Payouts UI (`web/src/lib/connect/`, `web/src/routes/account/payouts/`)**:
   - `connect-errors.ts`: add `email_not_verified: 'Verify your email address before setting up payouts.'`.
   - `PayoutsPanel.svelte` (receives `emailVerified?: boolean` from `session.athlete?.emailVerified ?? true`, or handles `403 email_not_verified`): if unverified, disables onboarding button and displays a prompt + resend verification email action.

---

## 7. Security, Concurrency & Failure Summary

| Scenario | Behavior |
|---|---|
| Duplicate signup (verified email) | Constant-cost argon2 hash ran before lookup; no DB mutation; duplicate notice emailed; returns identical `202` (zero enumeration). |
| Duplicate signup (unverified email) | Overwrites pending credentials (`email_verified_at IS NULL`), revokes prior tokens, sends fresh link, returns `202` (prevents squatting without password reset). |
| Verification link scanner (`GET`) | Verification only happens via `POST /session/verify-email` -> `POST /auth/verify-email`, never on HTTP `GET`. |
| Expired / reused / forged verification token | Uniform `400 verification_token_invalid`. |
| Unverified athlete calls Connect onboarding | `403 email_not_verified`, no Stripe Connect account created. |
| `PROOF_APPROVED` while athlete unverified or Connect not `READY` | Auction stays `PROOF_APPROVED`, zero Stripe calls, auto-paid within 60s once eligible. |
| Concurrent tick instances pick same `PROOF_APPROVED` auction | `claim` CAS + `markCompleted` CAS + deterministic `idempotencyKey: auction-payout:<auctionId>` ensure at most one Transfer and one `lifetimeSponsorshipCents` increment. |
| Crash after `transfers.create` before `markCompleted` | Within 24h: Stripe idempotency key replays same `tr_...`; >24h: `payoutAttempts > 1` checks `findTransferForAuction` via `transfer_group` before calling `transfers.create`. |
| Transfer rejected because destination Connect account became restricted | `destination_not_ready` logged at `error`, auction stays `PROOF_APPROVED` under 5-min lease backoff for HYR-25 alert. |

---

## 8. Monitoring (HYR-25 inputs)

- Alert on `outcome = 'PROOF_APPROVED'` with `updatedAt < now - 24h` (either athlete hasn't verified/onboarded, or payout is blocked/failing).
- Alert on `outcome = 'PROOF_APPROVED' AND payout_attempts >= 3` (repeated transfer failures or destination restriction).
- Alert on `error` log lines: `Auction <id> payout deferred`, `Auction <id> payout blocked`, `Auction <id> is PROOF_APPROVED but ...`.
- Tick log line gains `paidOut` and `payoutDeferred`.

---

## 9. Size & PR Split

Estimated total ~3,450 lines across docs, backend, schema, and web — well over the ~800-line cap and spanning multiple layers and actors (`notifications`, `auth/athletes`, `connect`, `stripe`, `auctions` payout job, `web`). Split into **9 focused, <= 800-line PRs** (see `docs/plans/2026-12-06-hyr-14-payouts-and-email-verification.md` for full dependency graph and per-slice estimates):

- **Docs**: Spec + Plan (docs only)
- **Slice A**: Email provider adapter (`ResendNotifierAdapter` + `MAIL_*` / `WEB_BASE_URL` env config) (~350 lines)
- **Slice B**: Athlete `emailVerifiedAt` schema + `EmailVerificationToken` store + `PublicAthlete.emailVerified` (~450 lines)
- **Slice C1**: Athlete email verification endpoints + signup enumeration fix + login gate (~620 lines)
- **Slice C2**: Connect onboarding `email_not_verified` gate (~140 lines)
- **Slice D1**: Web auth verification UI + BFF `/session/*` updates + `/verify-email` (~650 lines)
- **Slice D2**: Web `/account/payouts` `email_not_verified` UX (~120 lines)
- **Slice E**: Commission math + `StripeTransferId` + `StripeGateway.createTransfer` / `findTransferForAuction` (~450 lines)
- **Slice F**: Payout schema (`Auction` columns) + `PayoutAuctionsUsecaseDb` + Postgres int specs (~450 lines)
- **Slice G**: `PayoutAuctionsUsecase` + `PayoutNotifier` + `AuctionService` scheduler wiring + `approve -> payout` int spec + README (~650 lines)

---

## 10. Decisions Confirmed (User Approval 2026-12-06)

1. **Q1 — Email provider**: Confirmed `ResendNotifierAdapter` over built-in `fetch` (`MAIL_PROVIDER=resend|log`, zero new deps).
2. **Q2 — Verification vs Login & Enumeration**: Confirmed **Mode E1** (require verified email to log in -> `403 email_not_verified` after password check; `POST /auth/signup` always returns `202 { status: 'verification_pending' }`; unverified duplicate signups overwrite pending credentials). `ConnectService` and `PayoutAuctionsUsecase` enforce `emailVerifiedAt != null` as defense-in-depth.
3. **Q3 — `POST /auth/verify-email` response**: Confirmed `204 No Content` (user signs in on `/login`).
4. **Q4 — Payout trigger**: Confirmed automated `PayoutAuctionsUsecase` phase inside the 60s `AuctionSchedulerTask` tick.
5. **Q5 — Commission rounding**: Confirmed `Math.round` half-up (`roundPercentOfCents`).
6. **Q6 — Stripe fees & `Athlete.lifetimeSponsorshipCents`**: Confirmed platform absorbs Stripe fees inside the 15% / $5-min commission, and `lifetimeSponsorshipCents` increments by **gross winning bid (`grossAmountCents`)**.
7. **Q7 — Banned athlete payout policy**: Confirmed holding payouts for banned athletes (`!isBanned` filter in `findDue`).
8. **Q8 — Refund scope**: Confirmed HYR-14 covers payouts (`PROOF_APPROVED -> COMPLETED`) only; refunds (`EscrowTransaction.REFUNDED`) stay in HYR-15 / HYR-19.
9. **Q9 — Payout notifications**: Confirmed sending `'payout_sent_athlete'` on `COMPLETED` and deferring verification/Connect reminder emails to a follow-up ticket.

---

## 11. Follow-ups (own tickets)

1. Reminder notifications for `PROOF_APPROVED` auctions waiting on athlete email verification or Connect onboarding.
2. Athlete password reset flow.
3. Bounce handling + outbox / at-least-once delivery for `Notifier` (HYR-68 follow-up).
4. HTML email templates & legal/product copy review.
5. HYR-25 alert rules for `PROOF_APPROVED` age and `payoutAttempts >= 3`.
6. Cleanup of pre-existing `EscrowTransactionService.hasActiveAuthorization` dead method (HYR-11/12 follow-up).

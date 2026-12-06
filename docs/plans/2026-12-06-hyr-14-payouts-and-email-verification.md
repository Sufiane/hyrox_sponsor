# HYR-14: Athlete Email Verification, Connect Gating & Stripe Connect Payouts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real email delivery behind `Notifier`, require athlete email verification (while fixing `POST /auth/signup` email enumeration), gate Stripe Connect onboarding on verified email, and automate Stripe Connect payouts (`PROOF_APPROVED -> COMPLETED`) with 15% / $5-min commission and `lifetimeSponsorshipCents` tracking.

**Architecture:**
- **Notifications (`src/notifications/`)**: Keep `Notifier` port + `LoggingNotifierAdapter` (`MAIL_PROVIDER=log`), add `ResendNotifierAdapter` via Node 24 built-in `fetch` (`MAIL_PROVIDER=resend`).
- **Email verification (`src/athletes/`, `src/auth/`)**: `Athlete.emailVerifiedAt` + `EmailVerificationToken` (`tokenHash` SHA-256 hex, `EmailVerificationTokenHash` brand). Non-enumerating `POST /auth/signup` (`202`), `POST /auth/verify-email` (`204`), `POST /auth/verification-email/resend` (`202`), `POST /auth/login` gate (`403 email_not_verified`).
- **Connect gate (`src/connect/`)**: `ConnectService.loadEligibleAthlete` rejects `emailVerifiedAt == null` with `403 email_not_verified`.
- **Payouts (`src/common/`, `src/stripe/`, `src/auctions/usecases/payout-auctions/`)**: `computeCommission` (15%, $5 min), `StripeGateway.createTransfer` (uses `source_transaction` from captured PI's `latest_charge` + `transfer_group` + deterministic idempotency key) & `findTransferForAuction` (>24h recovery), `PayoutAuctionsUsecase` wired as a concurrent branch in `AuctionService.runLifecycleTick(now)`.
- **Web (`web/`)**: BFF `/session/signup` (`202` no cookie), `/session/verify-email`, `/session/resend-verification`, `/verify-email` page, `SignupForm` / `LoginForm` / `PayoutsPanel` updates.

**Tech Stack:** NestJS 12 ESM, Prisma 6.19.3 (PostgreSQL), Vitest 5 + `vitest-mock-extended`, `stripe@23.1.0` (`2026-10-28.endive`), SvelteKit + Tailwind. No new npm dependencies required if Resend uses built-in `fetch`.

**Spec:** `docs/specs/2026-12-06-hyr-14-payouts-and-email-verification-design.md` (see section 10 for Open Questions Q1–Q9 requiring user approval before building).

---

## Proposed Ticket / PR Split (read first)

Total estimated size: **~3,450 lines** (tests and migrations included, docs excluded). Exceeds the ~800-line PR cap and spans multiple layers and actors (`notifications`, `auth/athletes`, `connect`, `stripe`, `auctions` payout job, `web`). Split into **9 focused, <= 800-line PRs** across two largely independent tracks (**Track 1: Email & Verification** and **Track 2: Commission & Payouts**):

| Slice | Branch | Layer / Actor | Scope | Est. lines | Depends on |
|---|---|---|---|---|---|
| **Docs** | `hyr-14` | docs | Spec + Plan | docs only | none |
| **A** | `hyr-14-a` | backend (`notifications`, `config`) | `NotificationKind` extensions, `ResendNotifierAdapter`, `MAIL_*` & `WEB_BASE_URL` env validation, `.env.example` | ~350 | Docs |
| **B** | `hyr-14-b` | schema + backend (`athletes`, `auth`) | Migration (`email_verified_at`, `email_verification_tokens`), `EmailVerificationTokenHash`, `EmailVerificationTokenDb`, `AthleteDb` pending-upsert & verify, `PublicAthlete.emailVerified` | ~450 | Docs |
| **C1** | `hyr-14-c1` | backend (`auth`, `athletes`) | Verification templates, `POST /auth/verify-email`, `POST /auth/verification-email/resend`, non-enumerating `POST /auth/signup` (`202`), login `email_not_verified` gate, `README.md` | ~620 | A, B |
| **C2** | `hyr-14-c2` | backend (`connect`) | `ConnectService` `email_not_verified` gate (`403`) + unit/int spec updates + `README.md` | ~140 | B, C1 |
| **D1** | `hyr-14-d1` | web (`web/src/.../auth`, `session`, `verify-email`) | BFF `/session/*` routes + `SignupForm` `202` + `LoginForm` resend + `/verify-email` route + Vitest specs | ~650 | C1 contract (merge after C1) |
| **D2** | `hyr-14-d2` | web (`web/src/.../connect`) | `PayoutsPanel` + `connect-errors` `email_not_verified` UX + specs | ~120 | C2 contract, D1 (merge after C2) |
| **E** | `hyr-14-e` | backend (`common`, `stripe`) | `StripeTransferId`, `roundPercentOfCents` + `computeCommission`, `StripeGateway.createTransfer` & `findTransferForAuction` + adapter specs | ~450 | Docs |
| **F** | `hyr-14-f` | schema + backend (`auctions`) | Migration (`stripe_transfer_id`, `paid_out_at`, `payout_claimed_at`, `payout_attempts`), `PayoutAuctionsUsecaseDb` + unit + Postgres int specs | ~450 | Docs |
| **G** | `hyr-14-g` | backend (`auctions`) | `PayoutAuctionsUsecase` + `PayoutNotifier` + `PayoutMessages` + `AuctionService` tick wiring + `approve -> payout` int spec + `README.md` | ~650 | A, B, E, F |

### Dependency & Parallelism Map

```
Track 1 (Email + Verification + Connect Gate):
  Docs ──▶ [A (mail adapter)] ──┐
       └──▶ [B (auth schema)] ──┴──▶ [C1 (auth endpoints + enum fix)] ──▶ [C2 (connect gate)]
                                               │                                    │
                                               ▼ (parallel once C1 contract locked) ▼
                                             [D1 (web auth)] ──────────────────▶ [D2 (web payouts)]

Track 2 (Commission + Stripe Transfer + Payouts):
  Docs ──▶ [E (commission + Stripe transfer)] ──┐
       └──▶ [F (payout schema + db)] ───────────┼──▶ [G (payout usecase + tick wiring)]
       └──▶ [A (notifier)] + [B (emailVerifiedAt)] ┘
```

- **Parallel at start**: **A, B, E, F** have zero dependencies on one another and can run simultaneously.
- **Backend vs Frontend**: **D1** and **D2** can be implemented in parallel against mocked APIs once **C1/C2** HTTP contracts are confirmed, then merged after **C1/C2**. **Track 2 (E, F, G)** is backend-only (no web work).
- **Note on open decisions**: If user picks **Q2 Mode E2** (allow unverified login), **C1** drops the `login` / `refresh` `email_not_verified` checks and `upsertPendingRegistration` no longer overwrites existing unverified passwords; **D1** adds an unverified banner; **C2** becomes the primary enforcement point. If user picks **Q1** SES/SMTP instead of Resend, only **Slice A** changes.

### Global Constraints & Verification

- Hexagonal split: `*.service.ts` / `*.usecase.ts` never import `@prisma/client` or `src/prisma/` (`npm run lint:arch`). Only `src/stripe/stripe.adapter.ts` imports `stripe`.
- Explicit return types on every backend function/method; no single-letter variable names (except `i`/`j`/`k` in indexed `for` loops); no inline `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; no nested function declarations; no `!!`; `readonly` constructor params; numeric separators on 5+ digit literals; no barrel files.
- Error messages: snake_case domain error codes + `Logger.warn`/`error` at throw site (never log plaintext emails, passwords, tokens, or Stripe secrets).
- Tests: Vitest, nested `describe('when ...')` per conditional branch, short outcome-only `it(...)` titles.
- Migrations: additive only; run the shadow-DB `prisma migrate diff` sanity check from `README.md` on every schema slice (`B`, `F`) to ensure no `DROP` of hand-written constraints/indexes.
- Verify every slice before staging: `npm run verify` (`npm run verify:fast` + build) and `npm run test:integration` (when Postgres on port 5435 is running).
- Git workflow: stage and stop before committing so user can run `/crit`. Branch naming: `hyr-14-a`, `hyr-14-b`, etc.

---

## File Map

| Slice | Files | Action |
|---|---|---|
| **A** | `src/notifications/notifier.ts` | modify (`NotificationKind`) |
| **A** | `src/notifications/resend-notifier.adapter.ts` (+ `.spec.ts`) | new |
| **A** | `src/notifications/notifications.module.ts` (+ `.spec.ts`) | modify / new |
| **A** | `src/config/env.validation.ts` (+ `.spec.ts`), `.env.example`, `README.md` | modify |
| **B** | `prisma/schema.prisma`, `prisma/migrations/<ts>_add_athlete_email_verification/migration.sql` | modify / new |
| **B** | `src/common/email-verification-token-hash.ts` (+ `.spec.ts`) | new |
| **B** | `src/auth/email-verification-token.db.ts` (+ `.spec.ts`) | new |
| **B** | `src/athletes/athlete.db.ts` (+ `.spec.ts`), `src/athletes/public-athlete.ts` (+ `.spec.ts`) | modify |
| **C1** | `src/auth/auth-verification-messages.ts` (+ `.spec.ts`) | new |
| **C1** | `src/auth/dto/verify-email.dto.ts`, `resend-verification.dto.ts` (+ `.spec.ts`) | new |
| **C1** | `src/athletes/athlete.service.ts` (+ `.spec.ts`) | modify |
| **C1** | `src/auth/auth.service.ts` (+ `.spec.ts`), `auth.controller.ts` (+ `.spec.ts`), `auth.module.ts`, `auth.config.ts` | modify |
| **C1** | `README.md` | modify |
| **C2** | `src/connect/connect.service.ts` (+ `.spec.ts`), `src/connect/connect.int.spec.ts`, `README.md` | modify |
| **D1** | `web/src/lib/server/backend-auth.ts` (+ `.spec.ts`), `session-handlers.ts` (+ `.spec.ts`) | modify |
| **D1** | `web/src/routes/session/signup/+server.ts`, `verify-email/+server.ts`, `resend-verification/+server.ts` | modify / new |
| **D1** | `web/src/lib/auth/auth-types.ts`, `auth-api.ts` (+ `.spec.ts`), `auth-errors.ts` (+ `.spec.ts`), `session.svelte.ts` (+ `.spec.ts`) | modify |
| **D1** | `web/src/lib/auth/SignupForm.svelte` (+ `.spec.ts`), `LoginForm.svelte` (+ `.spec.ts`) | modify |
| **D1** | `web/src/routes/verify-email/+page.svelte`, `web/src/lib/auth/VerifyEmailPanel.svelte` (+ `.spec.ts`) | new |
| **D2** | `web/src/lib/connect/connect-errors.ts` (+ `.spec.ts`), `PayoutsPanel.svelte` (+ `.spec.ts`), `web/src/routes/account/payouts/+page.svelte` | modify |
| **E** | `src/common/stripe-ids.ts` (+ `.spec.ts`), `src/common/money.ts` (+ `.spec.ts`) | modify |
| **E** | `src/auctions/commission.ts` (+ `.spec.ts`) | new |
| **E** | `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts` (+ `.spec.ts`) | modify |
| **F** | `prisma/schema.prisma`, `prisma/migrations/<ts>_add_auction_payout_fields/migration.sql` | modify / new |
| **F** | `src/auctions/usecases/payout-auctions/payout-auctions.usecase.db.ts` (+ `.spec.ts`, `.int.spec.ts`) | new |
| **G** | `src/auctions/usecases/payout-auctions/payout-messages.ts` (+ `.spec.ts`), `payout-notifier.ts` (+ `.spec.ts`), `payout-auctions.usecase.ts` (+ `.spec.ts`), `payout-auctions.module.ts` | new |
| **G** | `src/auctions/auction.service.ts` (+ `.spec.ts`), `auction-scheduler.task.ts` (+ `.spec.ts`), `auctions.module.ts` | modify |
| **G** | `src/auctions/usecases/payout-auctions/approve-then-payout.int.spec.ts` | new |
| **G** | `README.md` | modify |

---

## Slice A: Email Provider Adapter & Config (~350 lines)

### Task A1: Env config & `NotificationKind` extensions
**Files:** `src/notifications/notifier.ts`, `src/config/env.validation.ts`, `src/config/env.validation.spec.ts`, `.env.example`

- [ ] Extend `NotificationKind` in `src/notifications/notifier.ts` with `'athlete_email_verification'`, `'athlete_signup_duplicate_notice'`, `'payout_sent_athlete'`.
- [ ] Add env fields to `EnvironmentVariables` in `src/config/env.validation.ts`:
  - `MAIL_PROVIDER`: `'log' | 'resend'` (`@IsIn(['log', 'resend'])`, default `'log'`)
  - `MAIL_FROM`: `@IsOptional()` `@IsString()` `@MinLength(3)`
  - `MAIL_RESEND_API_KEY`: `@IsOptional()` `@Matches(/^re_.+/)`
  - `WEB_BASE_URL`: `@IsUrl({ require_tld: false })` (required, no trailing slash — validate in `validateEnv` or strip/reject trailing `/`)
  - `EMAIL_VERIFICATION_TTL_SECONDS`: `@Type(() => Number)` `@IsInt()` `@Min(60)` default `86_400`
  - Cross-field validation in `validateEnv`: when `env.MAIL_PROVIDER === 'resend'`, require `MAIL_FROM` and `MAIL_RESEND_API_KEY` (throw `env_invalid`, log property name only, never log API key).
- [ ] Add unit tests in `src/config/env.validation.spec.ts` (`when MAIL_PROVIDER is log`, `when MAIL_PROVIDER is resend without MAIL_FROM`, `when MAIL_PROVIDER is resend without MAIL_RESEND_API_KEY`, `when WEB_BASE_URL is missing or invalid`).
- [ ] Update `.env.example` (`MAIL_PROVIDER=log`, `WEB_BASE_URL=http://localhost:5173`, `EMAIL_VERIFICATION_TTL_SECONDS=86400`, commented `MAIL_FROM` / `MAIL_RESEND_API_KEY`).

### Task A2: `ResendNotifierAdapter` & `NotificationsModule` wiring
**Files:** `src/notifications/resend-notifier.adapter.ts`, `src/notifications/resend-notifier.adapter.spec.ts`, `src/notifications/notifications.module.ts`, `src/notifications/notifications.module.spec.ts`, `README.md`

- [ ] Implement `ResendNotifierAdapter extends Notifier`:
  - Injects `ConfigService<EnvironmentVariables, true>` (and optional `fetch` injection token or protected helper for deterministic unit testing).
  - Calls `POST https://api.resend.com/emails` with `Authorization: Bearer <key>`, `Idempotency-Key: message.idempotencyKey`, JSON `{ from, to: [message.to], subject: message.subject, text: message.text }`, `signal: AbortSignal.timeout(10_000)`.
  - On non-2xx or fetch throw: log `error` with `kind`, `idempotencyKey`, HTTP status (never email address, never API key) and throw `new Error('mail_send_failed')`.
- [ ] Update `NotificationsModule` to register `LoggingNotifierAdapter` and `ResendNotifierAdapter` and provide `Notifier` via factory on `ConfigService` (`MAIL_PROVIDER`).
- [ ] Write unit tests for `ResendNotifierAdapter` (200 ok request shape + idempotency header, 4xx/5xx logs no email and throws `mail_send_failed`, network error throws `mail_send_failed`) and `NotificationsModule` provider selection (`log` vs `resend`).
- [ ] Document mail env vars in `README.md`.
- [ ] Run `npm run verify`, stage Slice A.

---

## Slice B: Athlete `emailVerifiedAt` Schema & Token Store (~450 lines)

### Task B1: Branded `EmailVerificationTokenHash` & Prisma Migration
**Files:** `src/common/email-verification-token-hash.ts`, `src/common/email-verification-token-hash.spec.ts`, `prisma/schema.prisma`, `prisma/migrations/<ts>_add_athlete_email_verification/migration.sql`

- [ ] Create `src/common/email-verification-token-hash.ts` (`EmailVerificationTokenHash`, `emailVerificationTokenHash(raw)` enforcing `/^[0-9a-f]{64}$/`, throws `InvalidValueError('email_verification_token_hash_invalid')`) + spec.
- [ ] Update `prisma/schema.prisma`:
  - `Athlete`: add `emailVerifiedAt DateTime? @map("email_verified_at") @db.Timestamptz(3)` and `emailVerificationTokens EmailVerificationToken[]`.
  - Add `model EmailVerificationToken` mapped to `email_verification_tokens` (`id`, `athleteId` FK `onDelete: Cascade`, `tokenHash` `@unique`, `expiresAt` `@db.Timestamptz(3)`, `usedAt` nullable `@db.Timestamptz(3)`, `createdAt` `@db.Timestamptz(3)`, `@@index([athleteId])`).
- [ ] Create migration with `npx prisma migrate dev --create-only --name add_athlete_email_verification`, inspect SQL (ensure no `DROP` of existing constraints), apply locally, run `npx prisma generate` and the `README.md` shadow-database `prisma migrate diff` check.

### Task B2: `EmailVerificationTokenDb`, `AthleteDb` & `PublicAthlete`
**Files:** `src/auth/email-verification-token.db.ts`, `src/auth/email-verification-token.db.spec.ts`, `src/athletes/athlete.db.ts`, `src/athletes/athlete.db.spec.ts`, `src/athletes/public-athlete.ts`, `src/athletes/public-athlete.spec.ts`

- [ ] Implement `EmailVerificationTokenDb` (Prisma-only):
  - `issueToken({ athleteId, tokenHash, expiresAt, now }): Promise<{ id: string }>`: in `$transaction`, `updateMany` prior `usedAt: null` tokens for `athleteId` to `usedAt: now`, then `create` new token row.
  - `findLatestCreatedAt(athleteId): Promise<Date | null>`: for resend cooldown check.
  - `consumeAndVerifyAthlete(tokenHash: EmailVerificationTokenHash, now: Date): Promise<'verified' | 'invalid' | 'athlete_banned'>`: in `$transaction`, `findUnique({ where: { tokenHash }, select: { id, athleteId, usedAt, expiresAt, athlete: { select: { isBanned } } } })`; if missing / `usedAt != null` / `expiresAt <= now` -> `'invalid'`; if `athlete.isBanned` -> `'athlete_banned'`; `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })` (if `count !== 1` -> `'invalid'`); `athlete.updateMany({ where: { id: athleteId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } })`; return `'verified'`.
- [ ] Add `upsertPendingRegistration` to `AthleteDb`:
  - Attempts `create`; on `P2002`, attempts `updateMany({ where: { email, emailVerifiedAt: null }, data: { name, passwordHash, adultAttestedAt, tosAcceptedAt, tosVersion } })` and fetches athlete:
    - Returns `{ outcome: 'created', athlete }` | `{ outcome: 'pending_updated', athlete }` | `{ outcome: 'already_verified', athlete }`.
- [ ] Update `PublicAthlete` in `src/athletes/public-athlete.ts` to include `emailVerified: athlete.emailVerifiedAt != null` (+ update `public-athlete.spec.ts`).
- [ ] Write unit specs for `EmailVerificationTokenDb` and `AthleteDb.upsertPendingRegistration` (mocked Prisma).
- [ ] Run `npm run verify`, stage Slice B.

---

## Slice C1: Athlete Email Verification, Signup Enumeration Fix & Login Gate (~620 lines)

### Task C1.1: Verification message templates & DTOs
**Files:** `src/auth/auth-verification-messages.ts`, `src/auth/auth-verification-messages.spec.ts`, `src/auth/dto/verify-email.dto.ts`, `src/auth/dto/resend-verification.dto.ts`, DTO specs, `src/auth/auth.config.ts`

- [ ] Extend `AuthConfig` with `webBaseUrl` (`WEB_BASE_URL`) and `emailVerificationTtlSeconds` (`EMAIL_VERIFICATION_TTL_SECONDS`).
- [ ] Create pure `auth-verification-messages.ts` building:
  - `emailVerificationMessage({ to, athleteName, verifyUrl, tokenId })` (`kind: 'athlete_email_verification'`, `idempotencyKey: 'verify-email:' + tokenId`).
  - `duplicateSignupNoticeMessage({ to, loginUrl, keySuffix })` (`kind: 'athlete_signup_duplicate_notice'`, `idempotencyKey: 'signup-dup:' + keySuffix`).
- [ ] Create `VerifyEmailDto` (`token`: `@IsString()`, `@IsNotEmpty()`, `@MaxLength(255)`) and `ResendVerificationDto` (`email`: `@IsEmail()`, `@MaxLength(254)`) + unit specs.

### Task C1.2: `AthleteService`, `AuthService`, `AuthController` & `AuthModule`
**Files:** `src/athletes/athlete.service.ts` (+ `.spec.ts`), `src/auth/auth.service.ts` (+ `.spec.ts`), `src/auth/auth.controller.ts` (+ `.spec.ts`), `src/auth/auth.module.ts`, `README.md`

- [ ] `TokenService`: add `createEmailVerificationToken()` (32 random bytes `base64url` + `hashEmailVerificationToken` using `sha256` hex -> `EmailVerificationTokenHash`) + `hashEmailVerificationToken(raw)`.
- [ ] `AthleteService`: add `registerPending(...)` delegating to `AthleteDb.upsertPendingRegistration(...)` (removes `email_already_registered` throw from `register` or replaces `register` with `registerPending`).
- [ ] `AuthService`:
  - `signup(input): Promise<{ status: 'verification_pending' }>`: validate 18+ + ToS + `normalizeEmail(input.email)` -> hash password first (constant-time) -> `athleteService.registerPending(...)` -> on `'created' | 'pending_updated'` issue token + `notifier.send(emailVerificationMessage(...))` -> on `'already_verified'` `notifier.send(duplicateSignupNoticeMessage(...))` -> return `{ status: 'verification_pending' }`.
  - `verifyEmail(rawToken): Promise<void>`: call `tokenDb.consumeAndVerifyAthlete(hash, new Date())`; `'invalid'` -> `BadRequestException('verification_token_invalid')`; `'athlete_banned'` -> `ForbiddenException('athlete_banned')`.
  - `resendVerificationEmail(rawEmail): Promise<{ status: 'verification_pending' }>`: normalize email; if athlete exists and `emailVerifiedAt == null && !isBanned` and cooldown (60s since latest token) passed -> issue token + send verification email; always return `{ status: 'verification_pending' }`.
  - `login`: after password check and `isBanned` check, if `athlete.emailVerifiedAt == null`, log `warn` and throw `ForbiddenException('email_not_verified')`.
  - `refresh`: after `isBanned` check, if `athlete.emailVerifiedAt == null`, log `warn` and throw `ForbiddenException('email_not_verified')`.
- [ ] `AuthController`:
  - `POST /auth/signup` -> `@HttpCode(202)`, `@Throttle(SENSITIVE_ROUTE_LIMIT)`
  - `POST /auth/verify-email` -> `@HttpCode(204)`, `@Header('Cache-Control', 'no-store')`, `@Throttle(SENSITIVE_ROUTE_LIMIT)`
  - `POST /auth/verification-email/resend` -> `@HttpCode(202)`, `@Throttle({ default: { limit: 3, ttl: 60_000 } })`
- [ ] `AuthModule`: import `NotificationsModule`, register `EmailVerificationTokenDb`.
- [ ] Update unit tests across `athlete.service.spec.ts`, `auth.service.spec.ts`, `auth.controller.spec.ts`, `token.service.spec.ts`.
- [ ] Update `README.md` Auth table.
- [ ] Run `npm run verify`, stage Slice C1.

---

## Slice C2: Connect Onboarding Email-Verification Gate (~140 lines)

**Files:** `src/connect/connect.service.ts`, `src/connect/connect.service.spec.ts`, `src/connect/connect.int.spec.ts`, `README.md`

- [ ] In `ConnectService.loadEligibleAthlete(athleteId)`: check `if (athlete.emailVerifiedAt == null)` -> `this.logger.warn(...)` -> `throw new ForbiddenError('email_not_verified')` (after `isBanned` and `isAdult`, before `createExpressAccount` / `createOnboardingLink`).
- [ ] Update `athleteRow(...)` helper in `src/connect/connect.service.spec.ts` and `createAthlete(...)` in `src/connect/connect.int.spec.ts` to include `emailVerifiedAt: new Date()` for existing happy-path cases; add `describe('when the athlete email is not verified')` asserting `ForbiddenError('email_not_verified')` and zero calls to `gateway.createExpressAccount` / `gateway.createOnboardingLink`.
- [ ] Update `README.md` Connect onboarding errors list (`email_not_verified` 403).
- [ ] Run `npm run verify` and `npm run test:integration`, stage Slice C2.

---

## Slice D1: Web Auth Email Verification & BFF Updates (~650 lines)

**Files:**
- `web/src/lib/server/backend-auth.ts` (+ `.spec.ts`), `web/src/lib/server/session-handlers.ts` (+ `.spec.ts`)
- `web/src/routes/session/signup/+server.ts`, `web/src/routes/session/verify-email/+server.ts`, `web/src/routes/session/resend-verification/+server.ts`
- `web/src/lib/auth/auth-types.ts`, `auth-api.ts` (+ `.spec.ts`), `auth-errors.ts` (+ `.spec.ts`), `session.svelte.ts` (+ `.spec.ts`)
- `web/src/lib/auth/SignupForm.svelte` (+ `.spec.ts`), `LoginForm.svelte` (+ `.spec.ts`), `VerifyEmailPanel.svelte` (+ `.spec.ts`)
- `web/src/routes/verify-email/+page.svelte`

- [ ] BFF (`backend-auth.ts`, `session-handlers.ts`, `/session/*` endpoints):
  - Update `signup` to expect backend `202 { status: 'verification_pending' }`, do not set `hyrox_refresh` cookie, forward `202` JSON.
  - Add `verifyEmail(token, clientIp)` -> `POST /auth/verify-email` (`204`, forwarding `X-Forwarded-For`).
  - Add `resendVerification(email, clientIp)` -> `POST /auth/verification-email/resend` (`202`, forwarding `X-Forwarded-For`).
  - Add SvelteKit server routes `POST /session/verify-email` and `POST /session/resend-verification`.
- [ ] Client auth (`auth-types.ts`, `auth-api.ts`, `auth-errors.ts`, `session.svelte.ts`):
  - Add `emailVerified: boolean` to `SessionAthlete` and `fetchAthlete` mapping.
  - Update `signup` return type to `{ status: 'verification_pending' }` (does not set authenticated state).
  - Add `verifyEmail(token)` and `resendVerification(email)` to `AuthApi`.
  - Map `email_not_verified` and `verification_token_invalid` in `auth-errors.ts` (drop `email_already_registered` if unused or keep harmless fallback).
- [ ] UI components & routes:
  - `SignupForm.svelte`: on success, show confirmation panel ("Check your email for a verification link") + "Resend verification email" button (60s UI disable cooldown) instead of logging in.
  - `LoginForm.svelte`: when server returns `email_not_verified`, show message + "Resend verification email" button for the entered email.
  - `VerifyEmailPanel.svelte` + `web/src/routes/verify-email/+page.svelte`: on mount (or button if token present), calls `verifyEmail(token)`; displays verified state with link to `/login`, or invalid/expired state with resend form.
- [ ] Update & add Vitest specs (`backend-auth.spec.ts`, `session-handlers.spec.ts`, `auth-api.spec.ts`, `auth-errors.spec.ts`, `session.spec.ts`, `SignupForm.spec.ts`, `LoginForm.spec.ts`, `VerifyEmailPanel.spec.ts`).
- [ ] Run `npm run verify`, stage Slice D1.

---

## Slice D2: Web `/account/payouts` `email_not_verified` UX (~120 lines)

**Files:** `web/src/lib/connect/connect-errors.ts` (+ `.spec.ts`), `web/src/lib/connect/PayoutsPanel.svelte` (+ `.spec.ts`), `web/src/routes/account/payouts/+page.svelte`

- [ ] Add `email_not_verified: 'Verify your email address before setting up payouts.'` to `connect-errors.ts` (+ spec).
- [ ] Pass `emailVerified={session.athlete?.emailVerified ?? true}` (and resend handler if needed) into `PayoutsPanel.svelte` so unverified sessions see a clear message and disabled onboarding button rather than hitting Stripe Connect unnecessarily, while still handling `403 email_not_verified` gracefully if returned by the API.
- [ ] Add Vitest cases in `PayoutsPanel.spec.ts` (`when emailVerified is false`, `when onboarding-link returns email_not_verified`).
- [ ] Run `npm run verify`, stage Slice D2.

---

## Slice E: Commission Math & Stripe Transfer Gateway (~450 lines)

### Task E1: `StripeTransferId` & Commission Helper
**Files:** `src/common/stripe-ids.ts` (+ `.spec.ts`), `src/common/money.ts` (+ `.spec.ts`), `src/auctions/commission.ts` (+ `.spec.ts`)

- [ ] Add `StripeTransferId` (`tr_...`) and `stripeTransferId(value)` to `src/common/stripe-ids.ts` (throws `stripe_transfer_id_invalid`) + spec.
- [ ] Add `roundPercentOfCents(amount: Cents, percent: number): Cents` (`Math.round((amount * percent) / 100)`) to `src/common/money.ts` + spec.
- [ ] Create `src/auctions/commission.ts`:
  - `COMMISSION_PERCENT = 15`, `MINIMUM_COMMISSION_CENTS = 500`.
  - `computeCommission(grossAmountCents: Cents): { commissionCents: Cents; payoutCents: Cents }`: `commissionCents = cents(Math.min(grossAmountCents, Math.max(MINIMUM_COMMISSION_CENTS, roundPercentOfCents(grossAmountCents, COMMISSION_PERCENT))))`, `payoutCents = cents(grossAmountCents - commissionCents)`.
  - Unit tests covering floor minimum (`$10.00` -> `$5.00` / `$5.00`), crossover (`$33.00` -> `$5.00`, `$34.00` -> `$5.10`), `$100.00` -> `$15.00` / `$85.00`, fractional rounding (`$110.25`), and zero/small invariant.

### Task E2: `StripeGateway.createTransfer` & `findTransferForAuction`
**Files:** `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`, `src/stripe/stripe.adapter.spec.ts`

- [ ] Add `CreateTransferInput`, `TransferCreation`, `createTransfer`, and `findTransferForAuction` to `StripeGateway` (`src/stripe/stripe-gateway.ts`).
- [ ] Implement `createTransfer` in `StripeAdapter`:
  - Retrieve `input.paymentIntentId`; assert `status === 'succeeded'` and non-null `latest_charge` string id (else log `error`, throw `StripeUnavailableError`).
  - Call `this.client.transfers.create({ amount: input.payoutCents, currency: 'usd', destination: input.destinationAccountId, source_transaction: chargeId, transfer_group: 'auction:' + input.auctionId, metadata: ... }, { idempotencyKey: 'auction-payout:' + input.auctionId })`.
  - Map `StripeInvalidRequestError` with destination/capability error (`param === 'destination'` or code in `['account_invalid', 'insufficient_capabilities_for_transfer', 'transfers_not_allowed']`) to `{ outcome: 'destination_not_ready', reason }` + `warn` log; all other errors via `toDomainError`.
- [ ] Implement `findTransferForAuction(auctionId)` via `this.client.transfers.list({ transfer_group: 'auction:' + auctionId, limit: 1 })`, branding `data[0].id` with `stripeTransferId`.
- [ ] Add comprehensive `StripeAdapter` unit tests for `createTransfer` (request shape, `source_transaction`, idempotency key, PI not succeeded / missing charge -> `StripeUnavailableError`, destination invalid/restricted -> `destination_not_ready`, network/auth errors) and `findTransferForAuction` (found vs empty).
- [ ] Run `npm run verify`, stage Slice E.

---

## Slice F: Payout Schema & `PayoutAuctionsUsecaseDb` (~450 lines)

**Files:**
- `prisma/schema.prisma`, `prisma/migrations/<ts>_add_auction_payout_fields/migration.sql`
- `src/auctions/usecases/payout-auctions/payout-auctions.usecase.db.ts` (+ `.spec.ts`, `.int.spec.ts`)

- [ ] Update `Auction` in `prisma/schema.prisma`:
  - `stripeTransferId String? @unique @map("stripe_transfer_id")`
  - `paidOutAt DateTime? @map("paid_out_at") @db.Timestamptz(3)`
  - `payoutClaimedAt DateTime? @map("payout_claimed_at") @db.Timestamptz(3)`
  - `payoutAttempts Int @default(0) @map("payout_attempts")`
- [ ] Create additive migration `add_auction_payout_fields`, verify SQL, `npx prisma generate`, run shadow-DB `prisma migrate diff` check.
- [ ] Implement `PayoutAuctionsUsecaseDb` (only ORM file in `payout-auctions/`):
  - `findDue(staleBefore, after, limit): Promise<AuctionId[]>`: `status = 'CLOSED'`, `outcome = 'PROOF_APPROVED'`, lease free (`payoutClaimedAt: null` or `<= staleBefore`), `raceEntry.athlete` has `emailVerifiedAt: { not: null }`, `isBanned: false`, `stripeConnectAccountId: { not: null }`, `stripeConnectDetailsSubmitted: true`, `stripeConnectPayoutsEnabled: true`. Cursor `id > after`, ordered `id asc`, `take: limit`.
  - `claim(auctionId, now, staleBefore): Promise<boolean>`: CAS `updateMany` with same `PROOF_APPROVED` + lease + athlete eligibility predicate, setting `payoutClaimedAt: now`, `payoutAttempts: { increment: 1 }`.
  - `releaseClaim(auctionId): Promise<void>`: clears `payoutClaimedAt: null` when eligibility changed mid-flight.
  - `loadPayout(auctionId): Promise<PayoutTarget | null>`: loads `payoutAttempts`, `zone`, `raceEntry` (`race.name`, `athlete: { id, name, email, emailVerifiedAt, isBanned, stripeConnectAccountId, stripeConnectDetailsSubmitted, stripeConnectPayoutsEnabled }`), `WON` bid (`id`, `amountCents`), and `CAPTURED` `EscrowTransaction` (`stripePaymentIntentId`, `amountCents`). Brands all ids/emails/money at this I/O boundary.
  - `markCompleted(input: { auctionId; athleteId; commissionCents; lifetimeIncrementCents; stripeTransferId; paidOutAt }): Promise<boolean>`: `$transaction` with CAS `auction.updateMany({ where: { id: auctionId, status: 'CLOSED', outcome: 'PROOF_APPROVED' }, data: { outcome: 'COMPLETED', commissionCents, stripeTransferId, paidOutAt, payoutClaimedAt: null } })`; if `count !== 1`, return `false`; otherwise `athlete.update({ where: { id: athleteId }, data: { lifetimeSponsorshipCents: { increment: lifetimeIncrementCents } } })` and return `true`.
- [ ] Write unit spec (mocked Prisma) and Postgres integration spec (concurrent `claim` -> one wins; `findDue` skips unverified email, unready Connect, banned athlete, and `AWAITING_PROOF`/`COMPLETED`; `markCompleted` CAS idempotency -> `lifetimeSponsorshipCents` incremented exactly once).
- [ ] Run `npm run verify` and `npm run test:integration`, stage Slice F.

---

## Slice G: `PayoutAuctionsUsecase`, Notifications & Scheduler Wiring (~650 lines)

**Files:**
- `src/auctions/usecases/payout-auctions/payout-messages.ts` (+ `.spec.ts`)
- `src/auctions/usecases/payout-auctions/payout-notifier.ts` (+ `.spec.ts`)
- `src/auctions/usecases/payout-auctions/payout-auctions.usecase.ts` (+ `.spec.ts`)
- `src/auctions/usecases/payout-auctions/payout-auctions.module.ts`
- `src/auctions/auction.service.ts` (+ `.spec.ts`), `auction-scheduler.task.ts` (+ `.spec.ts`), `auctions.module.ts`
- `src/auctions/usecases/payout-auctions/approve-then-payout.int.spec.ts`
- `README.md`

- [ ] Implement `payout-messages.ts`: pure `payoutSentMessage(context)` (`kind: 'payout_sent_athlete'`, `idempotencyKey: '${auctionId}:payout_sent_athlete'`, shows gross bid, commission, net payout, zone, race name, reference `auctionId`).
- [ ] Implement `PayoutNotifier` (failure-isolated try/catch, logs `warn` with error class name only, never email address, never rejects).
- [ ] Implement `PayoutAuctionsUsecase`:
  - Iterates `findDue` via `processInBatches`.
  - Claims -> loads -> checks invariants (missing `WON` bid or `CAPTURED` row -> error log + defer; mismatched amount -> error log + defer; athlete became ineligible -> `releaseClaim` without defer count).
  - Computes commission (`computeCommission`).
  - If `attempt > 1`, checks `stripe.findTransferForAuction(auctionId)` before `stripe.createTransfer`.
  - On `destination_not_ready`: logs `error`, increments `deferred` (lease stays for 5-min backoff).
  - On `transferred`: calls `db.markCompleted`; if `moved === true`, calls `payoutNotifier.notify(...)`, increments `paidOut`.
  - Any throw inside `payoutOne` logs `error` (`Auction ${auctionId} payout deferred (attempt ...): ...`) and increments `deferred`.
- [ ] Create `PayoutAuctionsModule` (imports `StripeModule`, `NotificationsModule`; exports `PayoutAuctionsUsecase`).
- [ ] Wire into `AuctionsModule`, `AuctionService.runLifecycleTick` (4th concurrent guarded branch, adding `paidOut` and `payoutDeferred` to `LifecycleTickResult`), and `AuctionSchedulerTask` log line.
- [ ] Write unit tests for `PayoutMessages`, `PayoutNotifier`, `PayoutAuctionsUsecase` (every branch + retry `findTransferForAuction` recovery + invariant checks + paging), and update `auction.service.spec.ts` & `auction-scheduler.task.spec.ts`.
- [ ] Write `approve-then-payout.int.spec.ts` (throwaway Postgres + fake `StripeGateway` + fake `Notifier`): proof approved while athlete unverified -> stays `PROOF_APPROVED` (no transfer) -> athlete verifies email & completes Connect -> next tick transfers net amount, writes `commissionCents`, `stripeTransferId`, increments `lifetimeSponsorshipCents`, moves to `COMPLETED`, sends `payout_sent_athlete`.
- [ ] Update `README.md` (Auction scheduling + HYR-25 payout monitoring notes).
- [ ] Run `npm run verify` and `npm run test:integration`, stage Slice G.

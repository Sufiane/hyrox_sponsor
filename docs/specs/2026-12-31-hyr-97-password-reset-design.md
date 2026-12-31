# HYR-97: Password reset (athlete + staff) - Design

Date: 2026-12-31. Ticket: HYR-97 `feat(auth): athlete password reset (+ staff)`. Plan: `docs/plans/2026-12-31-hyr-97-password-reset-plan.md`.

## 1. Problem

A locked-out athlete or staff member has no recovery path. The login form has no "forgot password" link (UX audit T5, `docs/specs/2026-12-24-ux-audit.md`), and the backend has no reset endpoint. Staff passwords can only be changed through the `npm run staff` CLI.

## 2. Scope

In:
- Athlete: request-reset and confirm-reset endpoints, token table, mail, refresh-token revocation.
- Staff: same pair of endpoints on `/staff/auth`, own token table, mail, staff session revocation.
- Web: `/forgot-password`, `/reset-password`, `/staff/forgot-password`, `/staff/reset-password`, "Forgot password?" links on both login pages, BFF routes.
- Shared contract in `shared/src/password-reset.ts`.

Out (follow-up tickets, not footnotes):
- Optional email change (separate feature: needs re-verification of the new address, notice to the old one).
- Remaining UX audit T5 items: show/hide password toggle, signup hint wording, checkbox targets.
- Purge job for expired reset tokens (model it on HYR-36 refresh-token purge).
- "Your password was changed" security notice email after a successful reset.
- Athlete `tokensValidAfter` (immediate access-token revocation, see 6.4).

## 3. Existing building blocks (verified in repo)

- Mail: `Notifier.send(OutboundMessage)` (`src/notifications/notifier.ts`), adapters `ResendNotifierAdapter` (throws `mail_send_failed` on failure) and `LoggingNotifierAdapter`. New `NotificationKind` values are needed.
- Token pattern: `EmailVerificationTokenDb` (issue voids prior unused tokens in a transaction; the reset variant does not, `findLatestCreatedAt`, consume with guarded `updateMany`), `emailVerificationTokenHash` brand, `TokenService.createEmailVerificationToken` (32 random bytes base64url, sha256 hex stored).
- Messages: `src/auth/auth-verification-messages.ts` builds `OutboundMessage`, idempotency key `<kind>:<tokenId>`.
- Refresh revocation: `RefreshTokenDb.revokeAllForAthlete`; staff `StaffDb.updateAndRevoke` sets `passwordHash`, `tokensValidAfter` and revokes `StaffRefreshToken` rows in one transaction; `StaffGuard` rejects access tokens with `iat <= tokensValidAfter`.
- Throttle: global `ThrottlerGuard` (60/60_000 per IP), per-route `@Throttle`, real client IP via `TRUST_PROXY_HOPS` and BFF `X-Forwarded-For` (HYR-31, `docs/plans/2026-10-09-auth-throttle-client-ip-plan.md`).
- Password rules: `src/auth/password-policy.ts`, 10 to 128 characters; hashing `PasswordHasher` (argon2id).
- Web: SvelteKit BFF (`web/src/routes/session/*`, `staff/session/*`) forwarding to Nest with the client IP; tokens in `web/src/lib/ui/ui-classes.ts`; `auth-classes.ts`; `LoginForm.svelte`; `VerifyEmailPanel.svelte`; `WEB_BASE_URL` already in env.

## 4. Approaches considered

Token storage:
- A. Reuse `EmailVerificationToken` with a `purpose` column. Rejected: email-verification `issueToken` voids all unused tokens of the athlete, so requesting a reset would kill a pending verification link and vice versa; staff has no such table anyway.
- B. New table per actor (`PasswordResetToken`, `StaffPasswordResetToken`), mirroring `RefreshToken` / `StaffRefreshToken`. Chosen: real FKs with cascade, independent cooldown, no polymorphic key.
- C. Stateless signed (JWT) reset links. Rejected: cannot be single-use without storage, and the existing pattern is hashed rows.

Athlete and staff in one slice or two: two. Different actors, different modules, different tables (repo rule: one actor per slice).

## 5. Design

### 5.1 Data

```
PasswordResetToken        (athlete)  password_reset_tokens
StaffPasswordResetToken   (staff)    staff_password_reset_tokens
  id        cuid PK
  <actor>Id FK, onDelete Cascade, @@index([<actor>Id])
  tokenHash String @unique        sha256 hex of 32 random bytes (base64url raw token)
  expiresAt timestamptz(3)
  usedAt    timestamptz(3)?
  createdAt timestamptz(3) default now
```

One Prisma migration for both tables. Hand-check generated SQL against the README drift check (`prisma migrate diff --from-migrations ... --to-schema-datamodel ... --shadow-database-url ...` must print only the two new tables' DDL before the migration is added, and `-- This is an empty migration.` after; no `DROP` of the hand-written CHECK/partial-index objects).

Brands: `PasswordResetTokenHash` (64 lowercase hex, `src/common/password-reset-token-hash.ts`, same shape as `emailVerificationTokenHash`), reused by both actors because the hash format is identical and each db only touches its own table. Ids reuse `AthleteId` / `StaffId`.

### 5.2 Request endpoint

`POST /auth/password-reset/request` body `{ email }`, `POST /staff/auth/password-reset/request` same. Always `202 { status: 'password_reset_requested' }` for any syntactically valid email.

Eligible = athlete exists, email verified, not banned (staff: exists and `isActive`). If eligible and the latest token for that actor is older than 60_000 ms (cooldown, same constant as verification resend): create a new token without voiding earlier ones (so a third party requesting every 60 s cannot kill a pending link) (TTL `PASSWORD_RESET_TTL_SECONDS`), then send the mail. Ineligible or in cooldown: do nothing, same response.

Non-enumeration (response body, status and timing):
- Identical body and status on every path.
- Mail is sent in the background (`void notifier.send(...).catch(log)`), so Resend latency and failures never reach the response.
- The whole request is padded to a floor of 400 ms (`withMinimumDuration`). Eligible path work is one lookup, one small transaction, one background send; the floor hides the few-ms difference between it and the early-exit path.
- Unverified athletes get no reset mail (they would otherwise learn the email is registered; signup already lets an unverified registration be re-submitted with a new password).

### 5.3 Confirm endpoint

`POST /auth/password-reset/confirm` body `{ token, newPassword }` and the staff twin. `204` on success, `400 password_reset_token_invalid` for unknown, used, expired or banned/inactive owner (one code, so state is not leaked), `400 validation_failed` for DTO violations (password 10 to 128).

The service hashes the new password first (argon2, equalises time with the happy path), then one DB transaction: load token joined to owner, reject if missing/used/expired/banned, guarded `updateMany` consume (`usedAt: null AND expiresAt > now`, `count === 1`), update password hash, void every other unused token of the owner, revoke sessions:
- Athlete: `RefreshToken.updateMany({ athleteId, revokedAt: null } -> revokedAt: now)`.
- Staff: set `tokensValidAfter = now` and revoke all `StaffRefreshToken` (same effect as `StaffDb.updatePassword`). Access tokens die immediately via `StaffGuard`.

No auto-login: confirm returns no tokens; the web redirects to the login page with a success notice. Reasons: reset link in an inbox is a bearer credential, so minting a session from it widens the blast radius of a leaked link; a fresh login also goes through the ban and verification checks.

### 5.4 Athlete access tokens

Athlete JWTs carry no revocation marker, so a stolen access token stays valid until it expires (`JWT_ACCESS_TTL_SECONDS`, default 900 s) even after reset. Accepted for this ticket; a `tokensValidAfter` column on athletes mirrors staff and is a follow-up. The refresh token, which is the long-lived credential, is revoked.

### 5.5 Mail

New kinds `athlete_password_reset`, `staff_password_reset`. Builders next to the module (`auth-password-reset-messages.ts`, `staff-password-reset-messages.ts`). Link `${WEB_BASE_URL}/reset-password?token=<raw>` and `${WEB_BASE_URL}/staff/reset-password?token=<raw>`. Idempotency key `password-reset:<tokenId>` / `staff-password-reset:<tokenId>`. Body states the expiry in minutes and "ignore this email if you did not request it". Mail failure: logged at error with token id, request still returns 202, token stays valid; the user retries after the cooldown. (Signup awaits the mail and surfaces a 500; reset deliberately does not, because failure vs success would be an enumeration oracle.)

### 5.6 Throttling

Per IP: request `3 / 60_000` (same as `RESEND_ROUTE_LIMIT`), confirm `10 / 60_000` athlete (`SENSITIVE_ROUTE_LIMIT`) and `5 / 60_000` staff (`LOGIN_LIMIT`). Per email: the 60 s DB cooldown (no per-email in-memory throttler key, which would need a custom tracker and would itself leak via 429). Limits are per process like all existing throttles. Per-IP works end to end only with `TRUST_PROXY_HOPS` configured (HYR-31); the plan does not change it.

### 5.7 Layering

No usecase layer: each operation is a short orchestration (lookup, cooldown, issue, send) over one db class; the repo rule says not to retrofit usecases onto short service-to-db flows. New files per actor: `*-password-reset.service.ts` (no ORM import) and `*-password-reset-token.db.ts` (only ORM file; returns `null`/result unions, never throws domain errors). `AuthService` and `StaffAuthService` are not modified; controllers gain two routes each and a constructor dependency.

Cross-module note: the token db updates the owner's password row and session rows in the same transaction (same precedent as `EmailVerificationTokenDb.consumeAndVerifyAthlete` and `StaffDb.updateAndRevoke`). The revoke logic is duplicated once for staff; flagged, not refactored.

### 5.8 Web

- `/forgot-password`: email field, submit, always shows "If an account exists for that email, we sent a reset link." (matches backend non-enumeration). Link back to login.
- `/reset-password?token=`: new password + confirm (hint states the real rule "10 to 128 characters"), submit; success shows a success banner and a "Sign in" link, no auto-login; `password_reset_token_invalid` shows an expired/invalid message with a link to `/forgot-password`. Missing token renders the same invalid state without calling the API. The page reads the token then removes it from the address bar with `history.replaceState` so it does not linger in history or leak via Referer.
- Staff twins under `/staff/...`.
- Forms are written once, generic over an api object, and reused by the staff pages. Styling only from `ui-classes.ts` / `auth-classes.ts` tokens and `PageHeader` / hero pattern of the login page; no new tokens.
- "Forgot password?" `LINK_CLASS` link under the password field on both login pages (T5 acceptance: recovery path visible).
- BFF: `/session/password-reset/{request,confirm}` and `/staff/session/password-reset/{request,confirm}` handlers forward body and client IP exactly like `resendVerification`; no cookies read or written.

### 5.9 Config

`PASSWORD_RESET_TTL_SECONDS`: int, min 60, default `3_600` (1 hour). Shared by both actors. Documented in `.env.example` and README. Link base reuses `WEB_BASE_URL` (already validated, no trailing slash). `StaffAuthConfig` gains `webBaseUrl` and `passwordResetTtlSeconds`.

## 6. Error codes (snake_case)

- `password_reset_token_invalid` (400): unknown, used, expired, owner banned/inactive.
- `validation_failed` (400): bad email shape, empty/oversize token, password outside 10 to 128.
- 429 from the throttler.
Log detail (token id, owner id, reason) goes to `Logger.warn`; nothing sensitive in response bodies.

## 7. Testing

Vitest (`vitest run`, `vitest.integration.config.ts` for `*.int.spec.ts` against throwaway Postgres, `vitest-mock-extended` for unit db specs, `createValidationPipe` for DTO specs). Nested `describe('when ...')`. Covered: token hash brand, minimum-duration helper (fake timers), db consume matrix (valid, used, expired, unknown, banned, concurrent double consume yields one success), session revocation, issue keeps earlier tokens usable, cooldown, service non-enumeration (same result for unknown, unverified, banned, cooldown; mail failure swallowed), controller wiring and `@Throttle` metadata, message builders, web forms, BFF handlers, API clients, pages.

## 8. PR split

Per-PR size cap is about 800 lines including tests, migrations and docs. Estimated total about 2_900 lines; split into six code PRs plus the docs PR (see plan header).

## 9. Product decisions taken without a product owner (open questions)

1. Token TTL 1 hour (env `PASSWORD_RESET_TTL_SECONDS`).
2. 60 s per-account cooldown between reset mails; no hourly cap.
3. Athlete and staff share the same TTL and cooldown.
4. Unverified athletes receive no reset mail (they must verify first).
5. Banned athlete / inactive staff: silent no-mail, confirm refuses with the generic invalid-token code.
6. Confirm does not log the user in; web sends them to the login page.
7. Reset does not mark email as verified.
8. Mail failure is silent to the requester (retry after cooldown).
9. Athlete access tokens survive up to 15 minutes after reset (no athlete `tokensValidAfter`).
10. Staff reset immediately kills staff access tokens and refresh tokens; athlete and staff identities are independent even if the email matches (resetting one never touches the other).
11. Email copy and subject lines (plain text, no branding), and the generic success wording on the forgot page.
12. New password must differ from nothing (no "not the same as the old password" rule, no breach/complexity check beyond 10 to 128).
13. 400 ms response floor on request endpoints.
14. Email change deferred; T5 remainder deferred; no "password changed" notice mail in this ticket.

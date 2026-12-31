# HYR-97: Password Reset (athlete + staff) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Locked-out athletes and staff can request a reset email and set a new password through single-use, expiring, hashed tokens, with sessions revoked and no account enumeration.

**Architecture:** Two new token tables (athlete, staff) mirroring the email-verification token pattern. New `*-password-reset.service.ts` + `*-password-reset-token.db.ts` pair per actor, wired into the existing auth / staff-auth controllers and modules. Mail goes through the existing `Notifier`. SvelteKit BFF routes forward to Nest; generic forgot/reset forms are reused by athlete and staff pages.

**Tech Stack:** NestJS 12, Prisma 6, `@nestjs/throttler`, argon2, Vitest (`vitest-mock-extended`), SvelteKit + Tailwind tokens in `web/src/lib/ui/ui-classes.ts`. No new dependencies.

**Spec:** `docs/specs/2026-12-31-hyr-97-password-reset-design.md` (read sections 5 and 9 first).

## Ticket split (PR budget about 800 lines each, tests/migrations/docs included)

| PR | Branch | Layer / actor | Scope | Tasks | Est. lines | Depends on |
|----|--------|---------------|-------|-------|-----------|-----------|
| P0 | docs | docs | spec + plan | - | ~700 (docs only) | - |
| P1 | `hyr-97` | schema + contract | shared contract, env, athlete table + migration (as merged, athlete only), brand, token helper, min-duration helper, athlete notification kind, README env | T1-T4 | ~350 | P0 |
| P2 | `hyr-97-athlete-api` | backend / athlete | token db, messages, DTOs, service, controller, module | T5-T9 | ~700 | P1 |
| P3 | `hyr-128` | backend / staff | same for staff, plus the staff token table + migration (`20261231110000_add_staff_password_reset_tokens`), `staff_password_reset` notification kind, `StaffAuthConfig` fields (P1 shipped athlete only) | T10-T13 | ~600 | P1 (parallel with P2) |
| P4 | `hyr-97-web-plumbing` | web / athlete | BFF handlers + routes, api client, validation, error copy | T14 | ~350 | P1 contract; merge after P2 |
| P5 | `hyr-97-web-pages` | web / athlete | generic forms, `/forgot-password`, `/reset-password`, login link | T15-T16 | ~500 | P4 (can be built in parallel against fakes) |
| P6 | `hyr-128` | web / staff | staff BFF, api, pages, staff login link | T17 | ~350 | P3, P5 |

Total about 2_900 lines. P2 is the biggest; if it passes 800 move the `*.int.spec.ts` into a follow-up commit PR. Branch names follow `hyr-97` convention from CLAUDE.md (key plus number; the ticket is HYR-97 so `hyr-97`, suffix only to distinguish PRs of one ticket; decide the exact names when cutting branches, rename before push, never after a PR exists).

Follow-up tickets to file (not in this plan): email change; UX audit T5 remainder (show/hide password, signup hint, checkbox targets); purge job for expired reset tokens (copy HYR-36); "password changed" notice mail; athlete `tokensValidAfter`.

## Global Constraints

- Hexagonal split: `*.service.ts` never imports Prisma; `*.db.ts` is the only ORM file, returns `null`/result unions, never throws domain errors. No usecase layer (spec 5.7). No barrel files.
- Explicit return types on every backend function; no single-letter variables (except `i/j/k` indexed loops); no inline `if`; blank line before `if/for/while/return/throw` unless first in block; no `!!x`; no nested function declarations; `readonly` constructor params; numeric separators on literals of 5+ digits (`60_000`, `3_600`).
- Error messages are snake_case codes (`password_reset_token_invalid`); readable detail goes to `Logger` at the throw site (`warn`).
- Brands: `PasswordResetTokenHash` built only by `passwordResetTokenHash()`/`hashPasswordResetToken()`; no `as` casts in services; casts only in `*.db.ts`.
- No dependency additions. Exact pins if one ever appears.
- Comments only for a non-obvious why.
- Tests: Vitest, nested `describe('when ...')`, short `it` titles stating only the outcome, shared setup in the `describe`'s `beforeEach`. Backend gates: `npm test`, `npm run typecheck`, `npm run lint`, `npm run lint:arch`, `npm run format:check`. Web gates: `npm test -w web`, `npm run check -w web`. Integration: `npm run test:integration` (needs local Postgres, see `docker-compose.yml`).
- Prisma schema change: hand-review the migration SQL and run the README drift check (see T3 step 5).
- Git: stage per task, do not commit before the user reviews with `/crit`; commit messages are Conventional Commits (`feat(auth): ...`, `feat(web): ...`) ending with the session Co-Authored-By line. Linear HYR-97: move to In Progress at start (check state first), In Review only when staged.

## File structure

Backend create: `src/common/password-reset-token-hash.ts`, `src/common/password-reset-token.ts`, `src/common/minimum-duration.ts` (+ specs); `src/auth/password-reset-token.db.ts`, `src/auth/password-reset.service.ts`, `src/auth/auth-password-reset-messages.ts`, `src/auth/dto/password-reset-request.dto.ts`, `src/auth/dto/password-reset-confirm.dto.ts` (+ specs); `src/staff-auth/staff-password-reset-token.db.ts`, `src/staff-auth/staff-password-reset.service.ts`, `src/staff-auth/staff-password-reset-messages.ts`, `src/staff-auth/dto/staff-password-reset-request.dto.ts`, `src/staff-auth/dto/staff-password-reset-confirm.dto.ts` (+ specs).
Backend modify: `prisma/schema.prisma`, `prisma/migrations/<ts>_add_password_reset_tokens/migration.sql`, `src/config/env.validation.ts`, `src/auth/auth.config.ts`, `src/staff-auth/staff-auth.config.ts`, `src/notifications/notifier.ts`, `src/auth/auth.controller.ts`, `src/auth/auth.module.ts`, `src/staff-auth/staff-auth.controller.ts`, `src/staff-auth/staff-auth.module.ts`, `.env.example`, `README.md`.
Shared create: `shared/src/password-reset.ts`, `shared/src/password-reset.spec.ts`.
Web create: `web/src/lib/auth/ForgotPasswordForm.svelte`, `ResetPasswordForm.svelte` (+ specs), `web/src/routes/forgot-password/+page.svelte`, `web/src/routes/reset-password/+page.svelte`, `web/src/routes/session/password-reset/request/+server.ts`, `.../confirm/+server.ts`, staff twins under `web/src/routes/staff/...` and `web/src/lib/staff/staff-password-reset-api.ts`.
Web modify: `web/src/lib/server/backend-auth.ts`, `session-handlers.ts`, `backend-staff-auth.ts`, `staff-session-handlers.ts`, `web/src/lib/auth/auth-api.ts`, `auth-types.ts`, `auth-errors.ts`, `validation.ts`, `web/src/lib/staff/staff-auth-errors.ts`, `LoginForm.svelte`, `StaffLoginForm.svelte` (+ their specs).

---

# PR P1: schema and contract (T1-T4)

### Task 1: Shared contract

**Files:** Create `shared/src/password-reset.ts`, `shared/src/password-reset.spec.ts`.

**Interfaces:**
- Produces (consumed by backend services/controllers and web):
  `PASSWORD_RESET_REQUESTED_STATUS = 'password_reset_requested'`, `type PasswordResetRequestedResult = { status: 'password_reset_requested' }`, `type PasswordResetRequestInput = { email: string }`, `type PasswordResetConfirmInput = { token: string; newPassword: string }`, `PASSWORD_RESET_TOKEN_INVALID = 'password_reset_token_invalid'`.

- [ ] **Step 1: Write the failing test** (`shared/src/password-reset.spec.ts`)

```ts
import { PASSWORD_RESET_REQUESTED_STATUS, PASSWORD_RESET_TOKEN_INVALID } from './password-reset';

describe('password reset contract', () => {
  it('keeps the wire status stable', () => {
    expect(PASSWORD_RESET_REQUESTED_STATUS).toBe('password_reset_requested');
  });

  it('keeps the invalid-token error code stable', () => {
    expect(PASSWORD_RESET_TOKEN_INVALID).toBe('password_reset_token_invalid');
  });
});
```

- [ ] **Step 2:** `npm test -w shared` Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `shared/src/password-reset.ts`

```ts
export const PASSWORD_RESET_REQUESTED_STATUS = 'password_reset_requested';
export const PASSWORD_RESET_TOKEN_INVALID = 'password_reset_token_invalid';

export type PasswordResetRequestedResult = { status: typeof PASSWORD_RESET_REQUESTED_STATUS };
export type PasswordResetRequestInput = { email: string };
export type PasswordResetConfirmInput = { token: string; newPassword: string };
```

- [ ] **Step 4:** `npm test -w shared && npm run check -w shared` Expected: PASS.
- [ ] **Step 5:** `git add shared/src/password-reset.ts shared/src/password-reset.spec.ts`

### Task 2: Env var and config fields

**Files:** Modify `src/config/env.validation.ts` (near `EMAIL_VERIFICATION_TTL_SECONDS`, constants block lines 28-31), `src/auth/auth.config.ts`, `src/staff-auth/staff-auth.config.ts`, `.env.example`, `README.md` (env table/section). Test: extend `src/config/env.validation.spec.ts` (create if absent, copy the BASE_ENV pattern from existing specs).

**Interfaces:** Produces `EnvironmentVariables.PASSWORD_RESET_TTL_SECONDS: number` (default `3_600`, min `60`); `AuthConfig.passwordResetTtlSeconds: number`; `StaffAuthConfig.passwordResetTtlSeconds: number` and `StaffAuthConfig.webBaseUrl: string`.

- [ ] **Step 1: Failing test**

```ts
describe('validateEnv PASSWORD_RESET_TTL_SECONDS', () => {
  describe('when it is not set', () => {
    it('defaults to 3_600', () => {
      expect(validateEnv(BASE_ENV).PASSWORD_RESET_TTL_SECONDS).toBe(3_600);
    });
  });

  describe('when it is a string integer of at least 60', () => {
    it('parses it as a number', () => {
      expect(validateEnv({ ...BASE_ENV, PASSWORD_RESET_TTL_SECONDS: '900' }).PASSWORD_RESET_TTL_SECONDS).toBe(900);
    });
  });

  describe.each(['59', '0', '-1', 'abc', '1.5'])('when it is %s', (value) => {
    it('rejects the env', () => {
      expect(() => validateEnv({ ...BASE_ENV, PASSWORD_RESET_TTL_SECONDS: value })).toThrow();
    });
  });
});
```

- [ ] **Step 2:** `npx vitest run src/config/env.validation.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.** In `env.validation.ts` add constants `DEFAULT_PASSWORD_RESET_TTL_SECONDS = 3_600`, `MIN_PASSWORD_RESET_TTL_SECONDS = 60` and, after `BIDDER_RECOVERY_TTL_SECONDS`:

```ts
  @Type(() => Number)
  @IsInt()
  @Min(MIN_PASSWORD_RESET_TTL_SECONDS)
  PASSWORD_RESET_TTL_SECONDS: number = DEFAULT_PASSWORD_RESET_TTL_SECONDS;
```

In `AuthConfig` add `readonly passwordResetTtlSeconds: number;` set from `config.get('PASSWORD_RESET_TTL_SECONDS', { infer: true })`. In `StaffAuthConfig` add `passwordResetTtlSeconds` the same way and `readonly webBaseUrl: string` from `config.get('WEB_BASE_URL', { infer: true })`. Add `PASSWORD_RESET_TTL_SECONDS=3600` to `.env.example` (value written without separator, env file) and one README line describing it.
- [ ] **Step 4:** run the spec and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** `git add src/config src/auth/auth.config.ts src/staff-auth/staff-auth.config.ts .env.example README.md`

### Task 3: Prisma models and migration

**Files:** Modify `prisma/schema.prisma`; create `prisma/migrations/20261231100000_add_password_reset_tokens/migration.sql`.

- [ ] **Step 1: Edit schema.** Add to `Athlete` the relation `passwordResetTokens PasswordResetToken[]` and to `StaffMember` `passwordResetTokens StaffPasswordResetToken[]`. Add models:

```prisma
model PasswordResetToken {
  id        String    @id @default(cuid())
  athleteId String    @map("athlete_id")
  tokenHash String    @unique @map("token_hash")
  expiresAt DateTime  @map("expires_at") @db.Timestamptz(3)
  usedAt    DateTime? @map("used_at") @db.Timestamptz(3)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  athlete Athlete @relation(fields: [athleteId], references: [id], onDelete: Cascade)

  @@index([athleteId])
  @@map("password_reset_tokens")
}

model StaffPasswordResetToken {
  id        String    @id @default(cuid())
  staffId   String    @map("staff_id")
  tokenHash String    @unique @map("token_hash")
  expiresAt DateTime  @map("expires_at") @db.Timestamptz(3)
  usedAt    DateTime? @map("used_at") @db.Timestamptz(3)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  staff StaffMember @relation(fields: [staffId], references: [id], onDelete: Cascade)

  @@index([staffId])
  @@map("staff_password_reset_tokens")
}
```

- [ ] **Step 2:** Generate: `npx prisma migrate dev --create-only --name add_password_reset_tokens` against the local DB, rename the folder timestamp to `20261231100000` if needed. Open the SQL. Expected content: two `CREATE TABLE`, two unique indexes on `token_hash`, two plain indexes, two `ADD FOREIGN KEY ... ON DELETE CASCADE ON UPDATE CASCADE`. Delete any `DROP` of `bid_one_leading_per_auction` or the CHECK constraints (README "Hand-written SQL" section) if Prisma proposes them.
- [ ] **Step 3:** `npx prisma generate`.
- [ ] **Step 4: Drift check (required).** Run the README procedure:

```sh
docker compose exec postgres psql -U hyrox -d postgres -c "CREATE DATABASE shadow_check"
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://hyrox:hyrox@localhost:5435/shadow_check?schema=public" --script
docker compose exec postgres psql -U hyrox -d postgres -c "DROP DATABASE shadow_check"
```

Expected output: `-- This is an empty migration.`. Any `DROP` means the migration SQL is wrong; fix before continuing.
- [ ] **Step 5:** `npm run typecheck` Expected: PASS. `git add prisma`

### Task 4: Brand, token helper, minimum-duration helper, notification kinds

**Files:** Create `src/common/password-reset-token-hash.ts`, `src/common/password-reset-token.ts`, `src/common/minimum-duration.ts` and a `.spec.ts` for each; modify `src/notifications/notifier.ts`.

**Interfaces:** Produces `PasswordResetTokenHash`, `passwordResetTokenHash(raw: string): PasswordResetTokenHash`, `createPasswordResetToken(): { token: string; hash: PasswordResetTokenHash }`, `hashPasswordResetToken(token: string): PasswordResetTokenHash`, `withMinimumDuration<T>(minimumMilliseconds: number, work: () => Promise<T>): Promise<T>`, `NotificationKind` gains `'athlete_password_reset' | 'staff_password_reset'`.

- [ ] **Step 1: Failing tests.**

```ts
// password-reset-token-hash.spec.ts
describe('passwordResetTokenHash', () => {
  describe('when the value is 64 lowercase hex chars', () => {
    it('returns it', () => {
      expect(passwordResetTokenHash('a'.repeat(64))).toBe('a'.repeat(64));
    });
  });

  describe.each(['', 'A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64)])('when the value is %j', (raw) => {
    it('throws password_reset_token_hash_invalid', () => {
      expect(() => passwordResetTokenHash(raw)).toThrow('password_reset_token_hash_invalid');
    });
  });
});

// password-reset-token.spec.ts
describe('createPasswordResetToken', () => {
  it('returns a url-safe token whose hash is its sha256', () => {
    const created = createPasswordResetToken();

    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.hash).toBe(hashPasswordResetToken(created.token));
  });

  it('returns a different token each time', () => {
    expect(createPasswordResetToken().token).not.toBe(createPasswordResetToken().token);
  });
});

// minimum-duration.spec.ts
describe('withMinimumDuration', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe('when the work finishes before the minimum', () => {
    it('resolves only after the minimum elapsed', async () => {
      let settled = false;
      const promise = withMinimumDuration(400, async () => 'done').then((value) => {
        settled = true;

        return value;
      });

      await vi.advanceTimersByTimeAsync(399);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await expect(promise).resolves.toBe('done');
    });
  });

  describe('when the work takes longer than the minimum', () => {
    it('adds no extra delay', async () => {
      const promise = withMinimumDuration(100, () => new Promise<string>((resolve) => setTimeout(() => resolve('slow'), 300)));

      await vi.advanceTimersByTimeAsync(300);
      await expect(promise).resolves.toBe('slow');
    });
  });
});
```

- [ ] **Step 2:** `npx vitest run src/common/password-reset-token-hash.spec.ts src/common/password-reset-token.spec.ts src/common/minimum-duration.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.**

```ts
// src/common/password-reset-token-hash.ts
import type { Brand } from './brand';
import { InvalidValueError } from './domain-error';

export type PasswordResetTokenHash = Brand<string, 'PasswordResetTokenHash'>;

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function passwordResetTokenHash(raw: string): PasswordResetTokenHash {
  if (!SHA256_HEX.test(raw)) {
    throw new InvalidValueError('password_reset_token_hash_invalid');
  }

  return raw as PasswordResetTokenHash;
}
```

```ts
// src/common/password-reset-token.ts
import { createHash, randomBytes } from 'node:crypto';
import { passwordResetTokenHash, type PasswordResetTokenHash } from './password-reset-token-hash';

const PASSWORD_RESET_TOKEN_BYTES = 32;

export type CreatedPasswordResetToken = { token: string; hash: PasswordResetTokenHash };

export function hashPasswordResetToken(token: string): PasswordResetTokenHash {
  return passwordResetTokenHash(createHash('sha256').update(token).digest('hex'));
}

export function createPasswordResetToken(): CreatedPasswordResetToken {
  const token = randomBytes(PASSWORD_RESET_TOKEN_BYTES).toString('base64url');

  return { token, hash: hashPasswordResetToken(token) };
}
```

```ts
// src/common/minimum-duration.ts
export async function withMinimumDuration<T>(minimumMilliseconds: number, work: () => Promise<T>): Promise<T> {
  const [result] = await Promise.all([
    work(),
    new Promise<void>((resolve) => setTimeout(resolve, minimumMilliseconds)),
  ]);

  return result;
}
```

In `notifier.ts` add `| 'athlete_password_reset' | 'staff_password_reset'` to `NotificationKind`.
- [ ] **Step 4:** run the three specs plus `npm run typecheck && npm run lint:arch`. Expected: PASS.
- [ ] **Step 5:** `git add src/common src/notifications/notifier.ts`

---

# PR P2: athlete backend (T5-T9)

### Task 5: `PasswordResetTokenDb`

**Files:** Create `src/auth/password-reset-token.db.ts`, `src/auth/password-reset-token.db.spec.ts`, `src/auth/password-reset-token.db.int.spec.ts`.

**Interfaces:**
- Consumes: `AthleteId`, `PasswordHash`, `PasswordResetTokenHash`, `PrismaService`.
- Produces:
  - `issueToken(input: { athleteId: AthleteId; tokenHash: PasswordResetTokenHash; expiresAt: Date }): Promise<{ id: string }>`
  - `findLatestCreatedAt(athleteId: AthleteId): Promise<Date | null>`
  - `consumeAndResetPassword(input: { tokenHash: PasswordResetTokenHash; passwordHash: PasswordHash; now: Date }): Promise<ConsumePasswordResetResult>` where `type ConsumePasswordResetResult = { outcome: 'reset'; athleteId: AthleteId } | { outcome: 'invalid' } | { outcome: 'athlete_banned'; athleteId: AthleteId }`

- [ ] **Step 1: Failing unit tests** (pattern of `email-verification-token.db.spec.ts`: `mockDeep<PrismaService>`, `$transaction.mockImplementation` running the callback with a deep-mocked `tx`). Cases, each its own `describe('when ...')`:
  - issueToken: creates only (no `updateMany`, earlier tokens stay usable; confirm voids siblings); returns `{ id }`.
  - findLatestCreatedAt: returns `createdAt` of latest, `null` when none.
  - consume when token unknown -> `{ outcome: 'invalid' }`, no writes.
  - consume when `usedAt != null` -> invalid. When `expiresAt <= now` -> invalid.
  - consume when owner banned -> `{ outcome: 'athlete_banned', athleteId }`, no writes.
  - consume when guarded `updateMany` returns `count: 0` (lost race) -> invalid, no password write.
  - consume happy path: calls, in order, token `updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } })`, `athlete.update({ where: { id: athleteId }, data: { passwordHash } })`, token `updateMany({ where: { athleteId, usedAt: null }, data: { usedAt: now } })` (voids siblings), `refreshToken.updateMany({ where: { athleteId, revokedAt: null }, data: { revokedAt: now } })`; returns `{ outcome: 'reset', athleteId }`.
- [ ] **Step 2:** `npx vitest run src/auth/password-reset-token.db.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.**

```ts
import { Injectable } from '@nestjs/common';
import type { AthleteId } from '../common/ids';
import type { PasswordHash } from '../common/password-hash';
import type { PasswordResetTokenHash } from '../common/password-reset-token-hash';
import { PrismaService } from '../prisma/prisma.service';

export type ConsumePasswordResetResult =
  | { outcome: 'reset'; athleteId: AthleteId }
  | { outcome: 'invalid' }
  | { outcome: 'athlete_banned'; athleteId: AthleteId };

@Injectable()
export class PasswordResetTokenDb {
  constructor(private readonly prisma: PrismaService) {}

  issueToken(input: {
    athleteId: AthleteId;
    tokenHash: PasswordResetTokenHash;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    return this.prisma.passwordResetToken.create({
      data: { athleteId: input.athleteId, tokenHash: input.tokenHash, expiresAt: input.expiresAt },
      select: { id: true },
    });
  }

  async findLatestCreatedAt(athleteId: AthleteId): Promise<Date | null> {
    const token = await this.prisma.passwordResetToken.findFirst({
      where: { athleteId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    return token?.createdAt ?? null;
  }

  consumeAndResetPassword(input: {
    tokenHash: PasswordResetTokenHash;
    passwordHash: PasswordHash;
    now: Date;
  }): Promise<ConsumePasswordResetResult> {
    return this.prisma.$transaction(async (tx): Promise<ConsumePasswordResetResult> => {
      const token = await tx.passwordResetToken.findUnique({
        where: { tokenHash: input.tokenHash },
        select: { id: true, athleteId: true, usedAt: true, expiresAt: true, athlete: { select: { isBanned: true } } },
      });

      if (token == null || token.usedAt != null || token.expiresAt <= input.now) {
        return { outcome: 'invalid' };
      }

      const athleteId = token.athleteId as AthleteId;

      if (token.athlete.isBanned) {
        return { outcome: 'athlete_banned', athleteId };
      }

      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: input.now } },
        data: { usedAt: input.now },
      });

      if (consumed.count !== 1) {
        return { outcome: 'invalid' };
      }

      await tx.athlete.update({ where: { id: athleteId }, data: { passwordHash: input.passwordHash } });
      await tx.passwordResetToken.updateMany({ where: { athleteId, usedAt: null }, data: { usedAt: input.now } });
      await tx.refreshToken.updateMany({ where: { athleteId, revokedAt: null }, data: { revokedAt: input.now } });

      return { outcome: 'reset', athleteId };
    });
  }
}
```

- [ ] **Step 4:** run unit spec. Expected: PASS.
- [ ] **Step 5: Integration spec** (`password-reset-token.db.int.spec.ts`, pattern of `refresh-token.db.int.spec.ts`: `createThrowawayDatabase`, `createAthlete` fixture, `describe.skipIf(!reachable)`). Cases: reset updates the hash and revokes two live refresh tokens; second consume of the same token yields `invalid`; `Promise.all` of two concurrent consumes yields exactly one `reset`; expired token yields `invalid` and leaves password untouched; issuing a second token keeps both usable, confirming one voids the sibling; deleting the athlete cascades its tokens. Run `npm run test:integration -- src/auth/password-reset-token.db.int.spec.ts`. Expected: PASS (or skipped locally without Postgres; CI requires it).
- [ ] **Step 6:** `git add src/auth/password-reset-token.db*.ts`

### Task 6: Message builder

**Files:** Create `src/auth/auth-password-reset-messages.ts`, `src/auth/auth-password-reset-messages.spec.ts`.

**Interfaces:** Produces `passwordResetMessage(input: { to: NormalizedEmail; athleteName: string; resetUrl: string; tokenId: string; expiresInMinutes: number }): OutboundMessage`.

- [ ] **Step 1: Failing test**

```ts
describe('passwordResetMessage', () => {
  const message = passwordResetMessage({
    to: normalizeEmail('jamie@example.com'),
    athleteName: 'Jamie',
    resetUrl: 'https://app.example/reset-password?token=abc',
    tokenId: 'tok-1',
    expiresInMinutes: 60,
  });

  it('uses the athlete_password_reset kind', () => {
    expect(message.kind).toBe('athlete_password_reset');
  });

  it('derives the idempotency key from the token id', () => {
    expect(message.idempotencyKey).toBe('password-reset:tok-1');
  });

  it('puts the link and the expiry in the body', () => {
    expect(message.text).toContain('https://app.example/reset-password?token=abc');
    expect(message.text).toContain('60 minutes');
  });
});
```

- [ ] **Step 2:** run, expect FAIL. **Step 3: Implement**

```ts
import type { NormalizedEmail } from '../common/email';
import type { OutboundMessage } from '../notifications/notifier';

export function passwordResetMessage(input: {
  to: NormalizedEmail;
  athleteName: string;
  resetUrl: string;
  tokenId: string;
  expiresInMinutes: number;
}): OutboundMessage {
  return {
    kind: 'athlete_password_reset',
    to: input.to,
    subject: 'Reset your HYROX password',
    text: `Hi ${input.athleteName},\n\nSet a new password for your HYROX account:\n${input.resetUrl}\n\nThis link expires in ${input.expiresInMinutes} minutes and can be used once. If you did not ask for this, you can ignore this email.`,
    idempotencyKey: `password-reset:${input.tokenId}`,
  };
}
```

- [ ] **Step 4:** run, expect PASS. **Step 5:** `git add src/auth/auth-password-reset-messages*.ts`

### Task 7: DTOs

**Files:** Create `src/auth/dto/password-reset-request.dto.ts`, `src/auth/dto/password-reset-confirm.dto.ts` and specs (copy the `createValidationPipe` pattern of `verify-email.dto.spec.ts`).

**Interfaces:** `PasswordResetRequestDto { email: string }` (`@IsEmail() @MaxLength(254)`); `PasswordResetConfirmDto { token: string; newPassword: string }` (`@IsString() @IsNotEmpty() @MaxLength(255)`; `@IsString() @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)`).

- [ ] **Step 1: Failing specs.** Request: accepts a valid email; `describe.each` over missing, `'not-an-email'`, 255-char address rejects with `validation_failed`. Confirm: accepts `{ token: 'raw', newPassword: 'a'.repeat(10) }` and 128-char password; rejects missing token, empty token, 256-char token, 9-char password, 129-char password, non-string password, each with `BadRequestException` / `validation_failed`.
- [ ] **Step 2:** run, FAIL. **Step 3: Implement**

```ts
// password-reset-request.dto.ts
import { IsEmail, MaxLength } from 'class-validator';

export class PasswordResetRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
```

```ts
// password-reset-confirm.dto.ts
import { IsNotEmpty, IsString, Length, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../password-policy';

export class PasswordResetConfirmDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  token!: string;

  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  newPassword!: string;
}
```

- [ ] **Step 4:** PASS. **Step 5:** `git add src/auth/dto`

### Task 8: `PasswordResetService`

**Files:** Create `src/auth/password-reset.service.ts`, `src/auth/password-reset.service.spec.ts`.

**Interfaces:**
- Consumes: `AthleteService.findByEmail(email: NormalizedEmail): Promise<AthleteWithCredentials | null>` (has `id`, `name`, `emailVerifiedAt`, `isBanned`), `PasswordResetTokenDb` (T5), `PasswordHasher.hash(plain): Promise<PasswordHash>`, `Notifier.send`, `AuthConfig` (`webBaseUrl`, `passwordResetTtlSeconds`), `createPasswordResetToken`, `hashPasswordResetToken`, `withMinimumDuration`, `passwordResetMessage`, shared contract.
- Produces: `PasswordResetService.requestReset(rawEmail: string): Promise<PasswordResetRequestedResult>`; `PasswordResetService.confirmReset(rawToken: string, newPassword: string): Promise<void>` (throws `BadRequestException('password_reset_token_invalid')`).

- [ ] **Step 1: Failing tests** (mock deps with `mockDeep`; fake timers where the floor matters). `describe` blocks:
  - requestReset, when the athlete is eligible (verified, not banned, no previous token): issues a token with `expiresAt = now + ttl * 1000`, sends one message to the normalized email whose text contains `${webBaseUrl}/reset-password?token=` plus the raw token, returns `{ status: 'password_reset_requested' }`.
  - when no athlete exists: does not issue or send, returns the same result.
  - when the athlete is unverified: no issue, no send, same result.
  - when the athlete is banned: no issue, no send, same result.
  - when the latest token is under 60_000 ms old: no issue, no send, same result.
  - when the latest token is 60_000 ms old or more: issues and sends.
  - when the mailer rejects: the call still resolves with the same result (flush microtasks), and `Logger.prototype.error` was called once.
  - timing: when the work is instant, the call does not resolve before 400 ms of fake time (use `vi.advanceTimersByTimeAsync`).
  - confirmReset, when the db returns `reset`: hashes the password via the hasher, calls `consumeAndResetPassword` with `hashPasswordResetToken(raw)`, the hash and a `Date`, resolves.
  - when `invalid`: throws `BadRequestException` with `password_reset_token_invalid`.
  - when `athlete_banned`: throws the same exception (same message, no distinction).
  - the hasher is called before the db (use `mock.invocationCallOrder`).
- [ ] **Step 2:** run, FAIL. **Step 3: Implement**

```ts
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  PASSWORD_RESET_REQUESTED_STATUS,
  PASSWORD_RESET_TOKEN_INVALID,
  type PasswordResetRequestedResult,
} from '@hyrox-sponsor/shared/password-reset';
import { AthleteService } from '../athletes/athlete.service';
import { normalizeEmail, type NormalizedEmail } from '../common/email';
import { withMinimumDuration } from '../common/minimum-duration';
import { createPasswordResetToken, hashPasswordResetToken } from '../common/password-reset-token';
import { Notifier, type OutboundMessage } from '../notifications/notifier';
import { AuthConfig } from './auth.config';
import { passwordResetMessage } from './auth-password-reset-messages';
import { PasswordHasher } from './password-hasher';
import { PasswordResetTokenDb } from './password-reset-token.db';

const RESET_COOLDOWN_MILLISECONDS = 60_000;
const REQUEST_MINIMUM_MILLISECONDS = 400;
const SECONDS_PER_MINUTE = 60;

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly athleteService: AthleteService,
    private readonly tokenDb: PasswordResetTokenDb,
    private readonly hasher: PasswordHasher,
    private readonly notifier: Notifier,
    private readonly config: AuthConfig,
  ) {}

  requestReset(rawEmail: string): Promise<PasswordResetRequestedResult> {
    return withMinimumDuration(REQUEST_MINIMUM_MILLISECONDS, () => this.issueIfEligible(normalizeEmail(rawEmail)));
  }

  async confirmReset(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = hashPasswordResetToken(rawToken);
    const passwordHash = await this.hasher.hash(newPassword);
    const result = await this.tokenDb.consumeAndResetPassword({ tokenHash, passwordHash, now: new Date() });

    if (result.outcome === 'reset') {
      return;
    }

    if (result.outcome === 'athlete_banned') {
      this.logger.warn(`Password reset refused: athlete ${result.athleteId} is banned`);
    } else {
      this.logger.warn('Password reset rejected: token invalid, used or expired');
    }

    throw new BadRequestException(PASSWORD_RESET_TOKEN_INVALID);
  }

  private async issueIfEligible(email: NormalizedEmail): Promise<PasswordResetRequestedResult> {
    const athlete = await this.athleteService.findByEmail(email);

    if (athlete == null || athlete.emailVerifiedAt == null || athlete.isBanned) {
      this.logger.warn('Password reset skipped: no eligible athlete for the email');

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const latest = await this.tokenDb.findLatestCreatedAt(athlete.id);

    if (latest != null && Date.now() - latest.getTime() < RESET_COOLDOWN_MILLISECONDS) {
      this.logger.warn(`Password reset skipped: cooldown active for athlete ${athlete.id}`);

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const now = new Date();
    const created = createPasswordResetToken();
    const issued = await this.tokenDb.issueToken({
      athleteId: athlete.id,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + this.config.passwordResetTtlSeconds * 1000),
      now,
    });

    this.sendInBackground(
      passwordResetMessage({
        to: email,
        athleteName: athlete.name,
        resetUrl: `${this.config.webBaseUrl}/reset-password?token=${created.token}`,
        tokenId: issued.id,
        expiresInMinutes: Math.round(this.config.passwordResetTtlSeconds / SECONDS_PER_MINUTE),
      }),
      issued.id,
    );

    return { status: PASSWORD_RESET_REQUESTED_STATUS };
  }

  // Awaiting the mailer would leak (via latency or a 500) whether the email exists.
  private sendInBackground(message: OutboundMessage, tokenId: string): void {
    this.notifier.send(message).catch((error: unknown) => {
      this.logger.error(`Password reset mail failed for token ${tokenId}: ${String(error)}`);
    });
  }
}
```

The shared contract is imported as `@hyrox-sponsor/shared/password-reset` (same form as `src/bidder-portal/bidder-portal.service.ts`).
- [ ] **Step 4:** run spec, PASS; `npm run typecheck`.
- [ ] **Step 5:** `git add src/auth/password-reset.service*.ts`

### Task 9: Controller routes and module wiring

**Files:** Modify `src/auth/auth.controller.ts`, `src/auth/auth.module.ts`, `src/auth/auth.controller.spec.ts`, `src/auth/auth-throttle-client-ip.spec.ts` (only if it enumerates routes), `README.md` (API section).

**Interfaces:** Produces `POST /auth/password-reset/request` (202, `{ status }`) and `POST /auth/password-reset/confirm` (204).

- [ ] **Step 1: Failing tests** in `auth.controller.spec.ts`: update the controller construction to pass a `mockDeep<PasswordResetService>` as third arg; `describe('requestPasswordReset')` returns the service result and passes `dto.email`; `describe('confirmPasswordReset')` calls `confirmReset(dto.token, dto.newPassword)` and resolves `undefined`. Add a throttle-metadata test: read `Reflect.getMetadata` for the throttler limit key on both handlers (follow `src/athlete-profile/athlete-profile.controller.spec.ts:61`: `Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.requestPasswordReset)` equals 3 and `'THROTTLER:TTLdefault'` equals 60_000; confirm route 10 / 60_000).
- [ ] **Step 2:** run, FAIL.
- [ ] **Step 3: Implement.** In the controller add `private readonly passwordResetService: PasswordResetService` as third constructor param, then

```ts
  @Post('password-reset/request')
  @HttpCode(202)
  @Throttle(RESEND_ROUTE_LIMIT)
  requestPasswordReset(@Body() dto: PasswordResetRequestDto): Promise<PasswordResetRequestedResult> {
    return this.passwordResetService.requestReset(dto.email);
  }

  @Post('password-reset/confirm')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @Throttle(SENSITIVE_ROUTE_LIMIT)
  confirmPasswordReset(@Body() dto: PasswordResetConfirmDto): Promise<void> {
    return this.passwordResetService.confirmReset(dto.token, dto.newPassword);
  }
```

In `AuthModule.providers` add `PasswordResetService` and `PasswordResetTokenDb`. README API section: document both routes, bodies, 202/204, `password_reset_token_invalid`, 429.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run lint && npm run lint:arch && npm run format:check`. Expected: PASS. If `lint:arch` complains about the `shared` import, follow the specifier other `src/` files use.
- [ ] **Step 5:** `git add src/auth README.md`

---

# PR P3: staff backend (T10-T13)

Staff twin of P2. Differences only: table `staffPasswordResetToken`, owner `StaffMember` (`isActive` instead of verified/banned), session revoke sets `tokensValidAfter` and revokes `StaffRefreshToken`, link `/staff/reset-password`, own config, no `emailVerifiedAt`.

### Task 10: `StaffPasswordResetTokenDb`

**Prerequisite (landed in P3, not P1):** `StaffPasswordResetToken` model with `StaffMember.passwordResetTokens` back-relation and its own migration, `staff_password_reset` kind in `src/notifications/notifier.ts`, and `webBaseUrl` / `passwordResetTtlSeconds` on `StaffAuthConfig` (config literals in specs need the two fields).

**Files:** Create `src/staff-auth/staff-password-reset-token.db.ts` + `.spec.ts` + `.int.spec.ts`.

**Interfaces:** Produces `issueToken({ staffId: StaffId; tokenHash: PasswordResetTokenHash; expiresAt: Date }): Promise<{ id: string }>` (creates only, no voiding of earlier tokens); `findLatestCreatedAt(staffId: StaffId): Promise<Date | null>`; `consumeAndResetPassword({ tokenHash; passwordHash: PasswordHash; now }): Promise<ConsumeStaffPasswordResetResult>` with `type ConsumeStaffPasswordResetResult = { outcome: 'reset'; staffId: StaffId } | { outcome: 'invalid' } | { outcome: 'staff_inactive'; staffId: StaffId }`.

- [ ] **Step 1: Failing unit tests**, same matrix as T5 with `isActive: false` -> `staff_inactive`. Happy path writes, in order: guarded token `updateMany`; `staffMember.update({ where: { id: staffId }, data: { passwordHash, tokensValidAfter: now } })`; sibling token void; `staffRefreshToken.updateMany({ where: { staffId, revokedAt: null }, data: { revokedAt: now } })`.
- [ ] **Step 2:** FAIL. **Step 3: Implement** by copying T5 with the substitutions above (token select joins `staff: { select: { isActive: true } }`; cast `token.staffId as StaffId`).
- [ ] **Step 4:** unit PASS. **Step 5: Integration spec:** same cases as T5 plus: after reset `tokensValidAfter` equals `now` and refresh rows are revoked; inactive staff yields `staff_inactive`. Run `npm run test:integration -- src/staff-auth/staff-password-reset-token.db.int.spec.ts`.
- [ ] **Step 6:** `git add src/staff-auth/staff-password-reset-token.db*.ts`

### Task 11: Message builder and DTOs

**Files:** Create `src/staff-auth/staff-password-reset-messages.ts`, `src/staff-auth/dto/staff-password-reset-request.dto.ts`, `src/staff-auth/dto/staff-password-reset-confirm.dto.ts` + specs.

**Interfaces:** `staffPasswordResetMessage({ to, staffName, resetUrl, tokenId, expiresInMinutes }): OutboundMessage` kind `staff_password_reset`, subject `Reset your HYROX staff password`, key `staff-password-reset:${tokenId}`. DTOs identical in shape and validation to T7 (`StaffPasswordResetRequestDto`, `StaffPasswordResetConfirmDto`), importing the password bounds from `../../auth/password-policy`.

- [ ] **Step 1-4:** TDD exactly like T6 and T7 (tests first: kind, key, link, expiry; DTO accept/reject matrix), then implement, then run `npx vitest run src/staff-auth`. Expected: PASS.
- [ ] **Step 5:** `git add src/staff-auth`

### Task 12: `StaffPasswordResetService`

**Files:** Create `src/staff-auth/staff-password-reset.service.ts` + spec.

**Interfaces:** Consumes `StaffService.findByEmail(email): Promise<StaffRow | null>`, `StaffPasswordResetTokenDb`, `PasswordHasher`, `Notifier`, `StaffAuthConfig` (`webBaseUrl`, `passwordResetTtlSeconds`). Produces `requestReset(rawEmail: string): Promise<PasswordResetRequestedResult>` and `confirmReset(rawToken: string, newPassword: string): Promise<void>`.

- [ ] **Step 1: Failing tests:** same matrix as T8 with: eligible = found and `isActive`; skipped when unknown, inactive, cooldown; link is `${webBaseUrl}/staff/reset-password?token=`; confirm maps `staff_inactive` and `invalid` to `BadRequestException('password_reset_token_invalid')`.
- [ ] **Step 2:** FAIL. **Step 3: Implement** as T8 (class `StaffPasswordResetService`, logger name, constants `RESET_COOLDOWN_MILLISECONDS = 60_000`, `REQUEST_MINIMUM_MILLISECONDS = 400`, `staff` wording in log lines, `staffPasswordResetMessage`). Duplicating the 15-line orchestration is deliberate: the two services depend on different dbs and configs, and extracting a generic base would couple the actors for no test benefit.
- [ ] **Step 4:** PASS. **Step 5:** `git add src/staff-auth/staff-password-reset.service*.ts`

### Task 13: Staff controller routes and module wiring

**Files:** Modify `src/staff-auth/staff-auth.controller.ts`, `staff-auth.module.ts`, `staff-auth.controller.spec.ts`, `README.md`.

- [ ] **Step 1: Failing tests:** controller spec constructs with a mocked `StaffPasswordResetService`; `requestPasswordReset` returns the result, `confirmPasswordReset` delegates; throttle metadata present on both routes.
- [ ] **Step 2:** FAIL. **Step 3: Implement**

```ts
const PASSWORD_RESET_REQUEST_LIMIT = { default: { limit: 3, ttl: 60_000 } };

  @Post('password-reset/request')
  @HttpCode(202)
  @Throttle(PASSWORD_RESET_REQUEST_LIMIT)
  requestPasswordReset(@Body() dto: StaffPasswordResetRequestDto): Promise<PasswordResetRequestedResult> {
    return this.passwordResetService.requestReset(dto.email);
  }

  @Post('password-reset/confirm')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @Throttle(LOGIN_LIMIT)
  confirmPasswordReset(@Body() dto: StaffPasswordResetConfirmDto): Promise<void> {
    return this.passwordResetService.confirmReset(dto.token, dto.newPassword);
  }
```

Module: import `NotificationsModule`; add `StaffPasswordResetService` and `StaffPasswordResetTokenDb` to providers. README: document staff routes.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run lint && npm run lint:arch && npm run format:check`. Expected: PASS. Also extend `token-isolation.spec.ts` only if it enumerates providers.
- [ ] **Step 5:** `git add src/staff-auth README.md`

---

# PR P4: web athlete plumbing (T14)

### Task 14: BFF handlers, routes, API client, validation, copy

**Files:** Modify `web/src/lib/server/backend-auth.ts` (+spec), `session-handlers.ts` (+spec), `web/src/lib/auth/auth-api.ts` (+spec), `auth-types.ts`, `auth-errors.ts` (+spec), `validation.ts` (+spec). Create `web/src/routes/session/password-reset/request/+server.ts`, `web/src/routes/session/password-reset/confirm/+server.ts`.

**Interfaces:**
- `BackendAuth.requestPasswordReset(email: string, clientIp: string | null): Promise<BackendAuthResult<PasswordResetRequestedResult>>` (POST `/auth/password-reset/request`, ok 202); `BackendAuth.confirmPasswordReset(token: string, newPassword: string, clientIp: string | null): Promise<BackendAuthResult<void>>` (POST `/auth/password-reset/confirm`, ok 204).
- `SessionHandlers.requestPasswordReset(request: Request, clientIp: string | null): Promise<Response>` (202 JSON) and `confirmPasswordReset(request, clientIp)` (204, `Cache-Control: no-store`); missing/non-string fields -> 400 `validation_failed`.
- `AuthApi.requestPasswordReset(email: string): Promise<PasswordResetRequestedResult>`; `AuthApi.confirmPasswordReset(token: string, newPassword: string): Promise<void>` hitting `/session/password-reset/request|confirm`.
- `validateForgotPassword({ email }): FieldErrors`; `validateResetPassword({ password, confirmPassword }): FieldErrors` (reuses `passwordError`, mismatch message `Passwords do not match.`).
- `authErrorMessage('password_reset_token_invalid')` -> `This reset link is invalid or has expired. Request a new one.`

- [ ] **Step 1: Failing tests**, patterned on the existing `resendVerification`/`verifyEmail` specs: backend-auth posts correct path, body and XFF header and maps 202/204 and error codes; handlers return 400 on bad body, pass-through failures, 202/204 on success; api client posts JSON to the right path and throws `AuthApiError(status, code)`; validation: empty/invalid email, short/long password, mismatch; error copy for the new code and 429.
- [ ] **Step 2:** `npm test -w web` Expected: FAIL.
- [ ] **Step 3: Implement** following `resendVerification` (BFF) and `verifyEmail` (204 with `no-store`) line for line; route files:

```ts
// web/src/routes/session/password-reset/request/+server.ts
import type { RequestHandler } from './$types';
import { resolveClientIp } from '../../../../lib/server/client-ip.ts';
import { sessionHandlers } from '../../../../lib/server/session-handlers.app.ts';

export const POST: RequestHandler = ({ request, getClientAddress }) =>
  sessionHandlers.requestPasswordReset(request, resolveClientIp(getClientAddress));
```

Confirm route is the same with `confirmPasswordReset`. Types come from `@hyrox-sponsor/shared/password-reset`.
- [ ] **Step 4:** `npm test -w web && npm run check -w web && npm run format:check`. Expected: PASS.
- [ ] **Step 5:** `git add web/src`

---

# PR P5: web athlete pages (T15-T16)

### Task 15: Generic forgot and reset forms

**Files:** Create `web/src/lib/auth/ForgotPasswordForm.svelte`, `ResetPasswordForm.svelte` + specs (pattern of `LoginForm.spec.ts`).

**Interfaces:**
- `ForgotPasswordForm` props: `{ request: (email: string) => Promise<unknown>; messageFor: (error: unknown) => string; idPrefix?: string; loginHref: string }`. On valid submit calls `request(email.trim())`; on success (or any non-throwing result) replaces the form with `<p role="status" class={SUCCESS_CLASS}>If an account exists for that email, we sent a reset link.</p>`; on throw shows `messageFor(error)` in the `role="alert"` region. Shows a `LINK_CLASS` link to `loginHref`.
- `ResetPasswordForm` props: `{ token: string | null; confirm: (token: string, password: string) => Promise<void>; messageFor: (error: unknown) => string; isInvalidToken: (error: unknown) => boolean; loginHref: string; forgotHref: string; idPrefix?: string }`. Fields: new password (`autocomplete="new-password"`, `HINT_CLASS` text `10 to 128 characters.`) and confirm. When `token == null` or `isInvalidToken(error)`: render `BANNER_DANGER_CLASS` `This reset link is invalid or has expired.` plus `LINK_CLASS` link to `forgotHref`. On success: `BANNER_SUCCESS_CLASS` `Password updated. Sign in with your new password.` plus `LINK_CLASS` link to `loginHref`; password state cleared; no login call.

- [ ] **Step 1: Failing specs** (nested `describe('when ...')`): forgot: invalid email shows field error and does not call `request`; valid submit calls `request` with trimmed email and shows the generic success message; rejected request shows `messageFor` text and keeps the form; button disabled and label `Sending...` while pending. Reset: missing token renders invalid banner and no inputs; mismatch shows `Passwords do not match.`, no call; valid submit calls `confirm(token, password)`; success shows the banner with login link and no inputs; `isInvalidToken` error shows invalid banner with forgot link; other error shows `messageFor`.
- [ ] **Step 2:** FAIL. **Step 3: Implement** the two components using only classes imported from `./auth-classes.ts` (`ERROR_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS`) and `../ui/ui-classes.ts` (`HINT_CLASS, SUCCESS_CLASS, BANNER_DANGER_CLASS, BANNER_SUCCESS_CLASS, LINK_CLASS`), structure and aria wiring copied from `LoginForm.svelte`, validation from T14. Input ids `${idPrefix}-email`, `${idPrefix}-password`, `${idPrefix}-confirm-password` (default prefix `forgot` / `reset`).
- [ ] **Step 4:** `npm test -w web && npm run check -w web`. PASS.
- [ ] **Step 5:** `git add web/src/lib/auth`

### Task 16: Pages and login link

**Files:** Create `web/src/routes/forgot-password/+page.svelte`, `web/src/routes/reset-password/+page.svelte`, `web/src/routes/forgot-password/forgot-password-page.spec.ts`, `web/src/routes/reset-password/reset-password-page.spec.ts`. Modify `web/src/lib/auth/LoginForm.svelte` + `LoginForm.spec.ts`.

- [ ] **Step 1: Failing tests:** login form renders a `Forgot password?` link with `href="/forgot-password"`; forgot page renders header `Forgot password` and the form; reset page, given `?token=abc`, renders the form and after mount `page.url`/`window.location` no longer contains the token (assert `history.replaceState` called with a path without `token`); reset page without token renders the invalid banner.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** Pages mirror `routes/login/+page.svelte` (`div.mx-auto.max-w-sm`, `header` with `HERO_CLASS`, `EYEBROW_CLASS`, `h1` classes). Forgot page builds `request` from `createAuthApi().requestPasswordReset`, `messageFor` from `authErrorMessage` + `AuthApiError`. Reset page:

```svelte
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  // ...imports as login page
  const token = page.url.searchParams.get('token');

  onMount(() => {
    if (token != null) {
      history.replaceState(history.state, '', page.url.pathname);
    }
  });
</script>
```

(capture the token into a non-reactive const before stripping so the form keeps it). `isInvalidToken` = `error instanceof AuthApiError && error.code === 'password_reset_token_invalid'`. In `LoginForm.svelte` add below the password field: `<a class={LINK_CLASS + ' text-sm'} href="/forgot-password">Forgot password?</a>` (import `LINK_CLASS` from `auth-classes`' source `../ui/ui-classes.ts`).
- [ ] **Step 4:** `npm test -w web && npm run check -w web && npm run format:check`. PASS. Manual check (dev server `npm --workspace=@hyrox-sponsor/web run dev` + API with `MAIL_PROVIDER=log`): request reset, copy link from the API log, open it, set a password, log in; reuse the link and confirm the invalid banner.
- [ ] **Step 5:** `git add web/src`

---

# PR P6: web staff (T17)

### Task 17: Staff BFF, api client, pages, login link

**Files:** Modify `web/src/lib/server/backend-staff-auth.ts`, `staff-session-handlers.ts` (+specs), `web/src/lib/staff/staff-auth-errors.ts` (+spec), `StaffLoginForm.svelte` (+spec). Create `web/src/lib/staff/staff-password-reset-api.ts` (+spec), `web/src/routes/staff/session/password-reset/request/+server.ts`, `.../confirm/+server.ts`, `web/src/routes/staff/forgot-password/+page.svelte`, `web/src/routes/staff/reset-password/+page.svelte` (+ page specs).

**Interfaces:** Mirror T14 for staff: `BackendStaffAuth.requestPasswordReset/confirmPasswordReset` hitting `/staff/auth/password-reset/request|confirm`; `StaffSessionHandlers.requestPasswordReset(request, clientIp)` / `confirmPasswordReset(request, clientIp)`; `createStaffPasswordResetApi(options?): { request(email): Promise<PasswordResetRequestedResult>; confirm(token, newPassword): Promise<void> }` hitting `/staff/session/password-reset/...`, throwing `StaffApiError`. `staffAuthErrorMessage('password_reset_token_invalid')` same copy as athlete. Staff pages reuse `ForgotPasswordForm` / `ResetPasswordForm` with `loginHref="/staff/login"`, `forgotHref="/staff/forgot-password"`, `idPrefix="staff-forgot"|"staff-reset"`, `PageHeader variant="hero" eyebrow="Staff"` like `routes/staff/login/+page.svelte`. Staff login form gains `Forgot password?` link to `/staff/forgot-password`. Check `web/src/routes/staff/+layout.svelte` and `StaffAuthGate` so the new `/staff/forgot-password` and `/staff/reset-password` routes are reachable while signed out (as `/staff/login` is); add them to whatever allowlist exists, with a test.

- [ ] **Step 1: Failing tests** as in T14/T16 for staff paths (no refresh cookie touched; XFF forwarded; token stripped from the address bar; login link present; signed-out access to both pages).
- [ ] **Step 2:** FAIL. **Step 3: Implement** by following the athlete code from T14-T16.
- [ ] **Step 4:** `npm test -w web && npm run check -w web && npm run format:check`. PASS. Manual e2e with a seeded staff (`npm run staff`) as in T16.
- [ ] **Step 5:** `git add web/src`

---

## Self-review

- Spec coverage: request non-enumerating (T8, T12 + floor T4 + background send); single-use expiring hashed token (T3, T5, T10, hash brand T4); mail via `Notifier` with new kinds (T4, T6, T11); confirm endpoint (T8-T9, T12-T13); refresh invalidation (T5 `refreshToken.updateMany`, T10 `staffRefreshToken` + `tokensValidAfter`); staff variant (P3, P6); throttling (T9, T13, spec 5.6); tests in every task; web pages with existing tokens and login links (T15-T17); env/TTL/base URL (T2); migration + drift check (T3); email change explicitly out (header, spec 2).
- Type consistency: `ConsumePasswordResetResult` outcomes `reset|invalid|athlete_banned` used in T8; staff `staff_inactive` used in T12; `PasswordResetRequestedResult` from shared used in T8, T9, T12, T13, T14; `passwordResetTtlSeconds` defined in T2 and used in T8, T12; `webBaseUrl` on `StaffAuthConfig` defined in T2, used in T12.
- Known soft spots for the executor to confirm: (1) whether the staff layout gates `/staff/forgot-password` (T17 note).

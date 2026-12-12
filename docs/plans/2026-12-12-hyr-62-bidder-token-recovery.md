# HYR-62 Email-Verified Bidder Token Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest who lost their bidder token can request a magic link by email and, on click, receive a fresh bidder token, with all older tokens revoked.

**Architecture:** An opaque single-use token (sha256 hash in a new `bidder_recovery_tokens` table) is emailed through the `Notifier` port. Two usecases under `src/bidders/usecases/` (`request-bidder-recovery`, `redeem-bidder-recovery`), each with its own `*.usecase.db.ts`. Redeem consumes the token and bumps `bidders.token_version` in one transaction, then `BidderTokenService.issue` signs the new token. The web adds a request button in `GuestCardCapture` and a `/bidder/recover` page.

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16, port 5435), `vitest-mock-extended`, SvelteKit + Tailwind.

**Spec:** `docs/specs/2026-12-12-hyr-62-bidder-token-recovery-design.md`. This plan assumes every "recommended" answer in spec section 9. If the user changes one, stop and re-plan the affected slice.

## Proposed ticket split (stacked / parallel PRs)

Total about 1_400 lines with tests, over the ~800 cap. One actor (public guest bidder), two layers (backend, web).

| Slice | Layer | Content | Est. lines (with tests) | Depends on |
|---|---|---|---|---|
| S1 | schema / contract | Tasks 1-3: model + migration, hash brand, token service, config/env, message kind + redaction | ~260 | none |
| S2 | backend | Tasks 4-6: request usecase + db + module, DTO, route, delegate, unit + int specs | ~380 | S1 |
| S3 | backend | Tasks 7-9: redeem usecase + db + module, DTO, route, delegate, unit + int specs | ~330 | S1, parallel to S2 |
| S4 | web | Task 10: `requestRecovery`, `GuestCardCapture` affordance | ~200 | S2 contract |
| S5 | web | Task 11: `redeemRecovery`, `/bidder/recover` page + panel | ~230 | S3 contract |

Order: S1, then S2 and S3 in parallel, then S4 and S5 in parallel (each after its backend). S2 and S3 both touch `bidder.controller.ts`, `bidder.service.ts` and `bidders.module.ts` (additive; second to merge rebases). Branches: `hyr-62` for the docs PR, then `hyr-62-s1` .. `hyr-62-s5` (never rename after the PR exists).

Backend vs web independence: backend (S1-S3) is independent of web; S4 and S5 can be built in parallel with S2 and S3 against the contract below using a fake `BidderApi`, but merge after them. Dispatch `backend-builder` for S1 first, then S2 and S3 in parallel; dispatch `frontend-builder` for S4 and S5 in parallel once the contract (this plan) is approved.

### Contract (for web slices)

- `POST /bidders/recovery-requests` body `{ "email": string }` -> `202 { "status": "recovery_pending" }` for any valid email. Invalid shape -> `400 validation_failed`. `429`.
- `POST /bidders/recovery-redemptions` body `{ "token": string }` (43 chars base64url) -> `201 { "bidderToken": string, "bidderTokenExpiresAt": string (ISO) }`. `401 bidder_recovery_link_invalid`. `400 validation_failed`. `429`.
- Link in the email: `${WEB_BASE_URL}/bidder/recover?token=<raw>`.

## Global Constraints

- Repo style: explicit return types on every function/method; no single-letter variables (loop counters `i`/`j`/`k` only); braces and body on their own line for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; constructor params `private readonly`; no comments unless a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.usecase.ts`, `*.service.ts` MUST NOT import Prisma; only `*.usecase.db.ts` does (`npm run lint:arch`). Call direction controller -> service -> usecase -> usecase db.
- Branded types: `BidderId` from `src/common/ids`, `NormalizedEmail` from `src/common/email`, new `BidderRecoveryTokenHash`. Cast to a brand only in `*.db.ts` reads or in the validating constructor, never in services.
- Errors: snake_case codes; readable detail to the class `Logger` (ids only). Never log the raw recovery token, its hash or the email address.
- Values: TTL default `900` (`BIDDER_RECOVERY_TTL_SECONDS`, min `60`); cooldown `60_000` ms; hourly cap `5`; request throttle `5` per `60_000` ms; redeem throttle `10` per `60_000` ms; token = 32 random bytes base64url (43 chars); error code `bidder_recovery_link_invalid`; notification kind `bidder_recovery_link`; idempotency key `bidder-recovery:<tokenRowId>`.
- Tests: Vitest, nested `describe('when ...')` per condition, short `it` titles, shared setup in that `describe`'s `beforeEach`.
- No new npm dependency (exact pins if one is ever added).
- Commits: Conventional Commits, end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before committing. Move HYR-62 to In Progress when starting; In Review only once staged.
- Gate per slice: `npm run verify:fast` green; `npm run test:integration` when Postgres (5435) is reachable.

---

# Slice S1: schema and contract

### Task 1: Prisma model and migration

**Files:**
- Modify: `prisma/schema.prisma` (add model after `Bidder`, add relation field on `Bidder`)
- Create: `prisma/migrations/20261212090000_add_bidder_recovery_tokens/migration.sql`

**Interfaces:**
- Produces: Prisma delegate `prisma.bidderRecoveryToken` with fields `id, bidderId, tokenHash (unique), expiresAt, usedAt, createdAt`.

- [ ] **Step 1: Add the model**

```prisma
model BidderRecoveryToken {
  id        String    @id @default(cuid())
  bidderId  String    @map("bidder_id")
  tokenHash String    @unique @map("token_hash")
  expiresAt DateTime  @map("expires_at") @db.Timestamptz(3)
  usedAt    DateTime? @map("used_at") @db.Timestamptz(3)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  bidder Bidder @relation(fields: [bidderId], references: [id], onDelete: Cascade)

  @@index([bidderId, createdAt])
  @@map("bidder_recovery_tokens")
}
```

Add `recoveryTokens BidderRecoveryToken[]` to `Bidder`.

- [ ] **Step 2: Generate the migration**

Run: `npx prisma migrate dev --create-only --name add_bidder_recovery_tokens` (Postgres on 5435 must be up). Rename the folder to the timestamp above only if the generated one sorts after the latest existing migration.
Expected: SQL creating the table, the unique index on `token_hash`, the `(bidder_id, created_at)` index and the FK with `ON DELETE CASCADE`.

- [ ] **Step 3: Apply and generate client**

Run: `npx prisma migrate deploy && npx prisma generate`
Expected: migration applied, no drift (`npx prisma migrate status` clean). The hand-written `bidders_bump_token_version` trigger is untouched (this table has no trigger).

- [ ] **Step 4: Commit (stage and stop for `/crit`)**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(bidders): add bidder recovery tokens table"
```

### Task 2: Hash brand, token service, config, env

**Files:**
- Create: `src/common/bidder-recovery-token-hash.ts`, `src/common/bidder-recovery-token-hash.spec.ts`
- Create: `src/bidders/bidder-recovery-token.service.ts`, `src/bidders/bidder-recovery-token.service.spec.ts`
- Create: `src/bidders/bidder-recovery.config.ts`, `src/bidders/bidder-recovery-token.module.ts`
- Modify: `src/config/env.validation.ts` (add `BIDDER_RECOVERY_TTL_SECONDS`), `src/config/env.validation.spec.ts`, `.env.example`

**Interfaces:**
- Produces:
  - `type BidderRecoveryTokenHash`, `bidderRecoveryTokenHash(raw: string): BidderRecoveryTokenHash` (throws `InvalidValueError('bidder_recovery_token_hash_invalid')` unless 64 lowercase hex).
  - `BidderRecoveryTokenService.create(): { token: string; hash: BidderRecoveryTokenHash }`, `.hash(token: string): BidderRecoveryTokenHash`.
  - `BidderRecoveryConfig { readonly ttlSeconds: number; readonly webBaseUrl: string }`.
  - `BidderRecoveryTokenModule` exports both providers.

- [ ] **Step 1: Write failing specs.** Mirror `src/common/email-verification-token-hash.spec.ts`: accepts 64 hex, rejects uppercase, short, empty. Service spec:

```ts
describe('BidderRecoveryTokenService', () => {
  const service = new BidderRecoveryTokenService();

  describe('create', () => {
    it('returns a 43 character base64url token', () => {
      expect(service.create().token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('returns the hash of the token', () => {
      const created = service.create();

      expect(created.hash).toBe(service.hash(created.token));
    });

    it('returns a different token each call', () => {
      expect(service.create().token).not.toBe(service.create().token);
    });
  });

  describe('hash', () => {
    it('is lowercase sha256 hex', () => {
      expect(service.hash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });
  });
});
```

Env spec: default `900`, rejects `59`, accepts `60`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/common/bidder-recovery-token-hash.spec.ts src/bidders/bidder-recovery-token.service.spec.ts src/config/env.validation.spec.ts`
Expected: FAIL (modules missing / property missing).

- [ ] **Step 3: Implement.** Brand file same shape as `email-verification-token-hash.ts`. Service:

```ts
const RECOVERY_TOKEN_BYTES = 32;

@Injectable()
export class BidderRecoveryTokenService {
  create(): CreatedBidderRecoveryToken {
    const token = randomBytes(RECOVERY_TOKEN_BYTES).toString('base64url');

    return { token, hash: this.hash(token) };
  }

  hash(token: string): BidderRecoveryTokenHash {
    return bidderRecoveryTokenHash(createHash('sha256').update(token).digest('hex'));
  }
}
```

Env: `@IsInt() @Min(MIN_BIDDER_RECOVERY_TTL_SECONDS) BIDDER_RECOVERY_TTL_SECONDS: number = DEFAULT_BIDDER_RECOVERY_TTL_SECONDS` with constants `900` and `60` next to the existing TTL constants; `.env.example` line `BIDDER_RECOVERY_TTL_SECONDS=900`. `BidderRecoveryConfig` reads `BIDDER_RECOVERY_TTL_SECONDS` and `WEB_BASE_URL` through `ConfigService<EnvironmentVariables, true>` like `AuthConfig`. Module provides and exports `BidderRecoveryConfig` and `BidderRecoveryTokenService`.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run src/common src/bidders src/config`
Expected: PASS.

- [ ] **Step 5: Commit (stage, stop for `/crit`)**

```bash
git add src/common src/bidders src/config .env.example
git commit -m "feat(bidders): add recovery token service and ttl config"
```

### Task 3: Notification kind, message, log redaction

**Files:**
- Modify: `src/notifications/notifier.ts` (add `'bidder_recovery_link'` to `NotificationKind`)
- Modify: `src/notifications/logging-notifier.adapter.ts`, `src/notifications/logging-notifier.adapter.spec.ts`
- Create: `src/bidders/bidder-recovery-messages.ts`, `src/bidders/bidder-recovery-messages.spec.ts`

**Interfaces:**
- Produces: `bidderRecoveryMessage(input: { to: NormalizedEmail; recoveryUrl: string; tokenId: string; ttlMinutes: number }): OutboundMessage` with `kind 'bidder_recovery_link'`, `idempotencyKey 'bidder-recovery:' + tokenId`, subject `Your HYROX bidding sign-in link`.

- [ ] **Step 1: Write failing specs.** Message: kind, `to`, idempotency key, text contains the URL and `15 minutes` and "ignore" wording, text contains no card or amount wording. Logging adapter: in production (`process.env.NODE_ENV = 'production'`) debug output of a message containing `https://x/bidder/recover?token=abc_DEF-123` contains `/bidder/recover?token=***` and not `abc_DEF-123`; outside production the link is kept; the existing `/pay/<token>` redaction tests still pass.
- [ ] **Step 2: Run to verify failure.** `npx vitest run src/notifications src/bidders/bidder-recovery-messages.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.** Message text:

```
Use this link to sign in to bidding on this device:
<recoveryUrl>

The link works once and expires in <ttlMinutes> minutes.
If you did not ask for it, you can ignore this email.
```

Extend the redaction in `logging-notifier.adapter.ts` with a second pattern `/\/bidder\/recover\?token=[^\s&#]+/g` -> `/bidder/recover?token=***`, applied together with the `/pay/` one.

- [ ] **Step 4: Run to verify pass.** `npx vitest run src/notifications src/bidders` Expected: PASS.
- [ ] **Step 5: Gate and commit.** `npm run verify:fast`, then stage; commit message `feat(notifications): add bidder recovery link message`.

---

# Slice S2: backend, request a link

### Task 4: Request usecase, db, module

**Files:**
- Create: `src/bidders/usecases/request-bidder-recovery/request-bidder-recovery.usecase.ts`
- Create: `src/bidders/usecases/request-bidder-recovery/request-bidder-recovery.usecase.db.ts`
- Create: `src/bidders/usecases/request-bidder-recovery/request-bidder-recovery.module.ts`
- Test: `request-bidder-recovery.usecase.spec.ts`, `request-bidder-recovery.usecase.db.spec.ts` (same folder)

**Interfaces:**
- Consumes: `BidderRecoveryTokenService`, `BidderRecoveryConfig`, `Notifier`, `bidderRecoveryMessage`, `normalizeEmail`, `bidderId`.
- Produces:
  - `RequestBidderRecoveryUsecaseDb`:
    - `findByEmail(email: NormalizedEmail): Promise<{ id: string; defaultPaymentMethodId: string | null } | null>`
    - `findLatestCreatedAt(id: BidderId): Promise<Date | null>`
    - `countCreatedSince(id: BidderId, since: Date): Promise<number>`
    - `issueToken(input: { bidderId: BidderId; tokenHash: BidderRecoveryTokenHash; expiresAt: Date; now: Date }): Promise<{ id: string }>` (transaction: `updateMany({ where: { bidderId, usedAt: null }, data: { usedAt: now } })` then `create`, mirroring `EmailVerificationTokenDb.issueToken`).
  - `RequestBidderRecoveryUsecase.execute(input: { email: string }): Promise<void>`.
  - `RequestBidderRecoveryModule` exports the usecase; imports `BidderRecoveryTokenModule`, `NotificationsModule`.

- [ ] **Step 1: Write failing unit specs** (`mockDeep` for db, token service, notifier; fixed system time with `vi.useFakeTimers`):

```ts
describe('RequestBidderRecoveryUsecase', () => {
  describe('when no bidder has the email', () => {
    it('issues nothing and sends nothing', async () => { /* findByEmail -> null */ });
  });

  describe('when the bidder has no saved card', () => {
    it('issues nothing and sends nothing', async () => { /* defaultPaymentMethodId null */ });
  });

  describe('when a token was created less than 60 seconds ago', () => {
    it('issues nothing and sends nothing', async () => {});
  });

  describe('when 5 tokens were created in the last hour', () => {
    it('issues nothing and sends nothing', async () => {});
  });

  describe('when the bidder has a saved card', () => {
    it('issues a token expiring after the configured ttl', async () => {});
    it('sends the recovery message with the link, the token row id and the bidder email', async () => {});
    it('does not wait for the send', async () => { /* notifier.send never resolves; execute still resolves */ });

    describe('when the send rejects', () => {
      it('does not throw and logs a warning without the token', async () => {});
    });
  });
});
```

DB spec: `findByEmail` queries `bidder.findUnique({ where: { email } })` selecting only `id` and `defaultPaymentMethodId`; `countCreatedSince` filters `createdAt >= since`; `issueToken` supersedes unused rows then creates, inside one `$transaction`.

- [ ] **Step 2: Run to verify failure.** `npx vitest run src/bidders/usecases/request-bidder-recovery` Expected: FAIL.
- [ ] **Step 3: Implement.** Usecase core:

```ts
async execute(input: { email: string }): Promise<void> {
  const email = normalizeEmail(input.email);
  const bidder = await this.db.findByEmail(email);

  if (bidder === null || bidder.defaultPaymentMethodId == null) {
    return;
  }

  const id = bidderId(bidder.id);
  const now = new Date();

  if (await this.isRateLimited(id, now)) {
    this.logger.debug(`Recovery request for bidder ${id} skipped by rate limit`);

    return;
  }

  const created = this.tokens.create();
  const issued = await this.db.issueToken({
    bidderId: id,
    tokenHash: created.hash,
    expiresAt: new Date(now.getTime() + this.config.ttlSeconds * 1000),
    now,
  });

  this.deliver(id, bidderRecoveryMessage({
    to: email,
    recoveryUrl: `${this.config.webBaseUrl}/bidder/recover?token=${created.token}`,
    tokenId: issued.id,
    ttlMinutes: Math.round(this.config.ttlSeconds / 60),
  }));
}
```

`deliver` is a private method: `this.notifier.send(message).catch((error: unknown) => this.logger.warn(...errorClass...))` (not awaited, returns `void`). `isRateLimited`: latest within `COOLDOWN_MILLISECONDS = 60_000` or `countCreatedSince(id, now - 3_600_000) >= HOURLY_TOKEN_CAP = 5`. The `bidderId(...)` cast of the db row is the only brand conversion (validating constructor). No log line contains the email or the token.
- [ ] **Step 4: Run to verify pass.** `npx vitest run src/bidders/usecases/request-bidder-recovery && npm run lint:arch` Expected: PASS, no arch violation.
- [ ] **Step 5: Commit (stage, stop for `/crit`)**: `feat(bidders): add request bidder recovery usecase`.

### Task 5: DTO, delegate, route

**Files:**
- Create: `src/bidders/dto/request-bidder-recovery.dto.ts`
- Modify: `src/bidders/bidder.service.ts` + `bidder.service.spec.ts` (delegate `requestRecovery(input: { email: string }): Promise<void>`), `src/bidders/bidder.controller.ts` + `bidder.controller.spec.ts`, `src/bidders/bidders.module.ts` (import `RequestBidderRecoveryModule`)

**Interfaces:**
- Consumes: `RequestBidderRecoveryUsecase.execute`.
- Produces: `POST /bidders/recovery-requests` -> `202 { status: 'recovery_pending' }`; `RecoveryRequestResponse = { status: 'recovery_pending' }`.

- [ ] **Step 1: Write failing specs.** Controller: valid email -> 202 and body `{ status: 'recovery_pending' }` with `Cache-Control: no-store`; response is identical when the service resolves for a known and unknown email (service is void); invalid email -> 400 `validation_failed` (use the same pipe setup as the existing `POST /bidders/setup-intents` controller spec); 6th call in a minute -> 429. Service: delegates once with the input.
- [ ] **Step 2: Run to verify failure.** `npx vitest run src/bidders/bidder.controller.spec.ts src/bidders/bidder.service.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.** DTO copies the email validators of `CreateSetupIntentDto`. Controller:

```ts
const RECOVERY_REQUEST_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@Post('recovery-requests')
@HttpCode(202)
@Throttle(RECOVERY_REQUEST_LIMIT)
@Header('Cache-Control', 'no-store')
async requestRecovery(@Body() body: RequestBidderRecoveryDto): Promise<RecoveryRequestResponse> {
  await this.service.requestRecovery({ email: body.email });

  return { status: 'recovery_pending' };
}
```

- [ ] **Step 4: Run to verify pass.** `npx vitest run src/bidders` Expected: PASS.
- [ ] **Step 5: Commit**: `feat(bidders): add recovery request endpoint`.

### Task 6: Integration spec and README

**Files:**
- Create: `src/bidders/usecases/request-bidder-recovery/request-bidder-recovery.usecase.int.spec.ts` (pattern: `create-payment-setup.usecase.int.spec.ts`, throwaway Postgres, real db, real token service, fake `Notifier`)
- Modify: `README.md` (bidder recovery section: endpoint, env `BIDDER_RECOVERY_TTL_SECONDS`, `WEB_BASE_URL` needed in production)

- [ ] **Step 1: Write the int spec.** Cases: carded bidder -> one row, hash matches the token in the sent link, `expires_at` = now + ttl; second request inside 60 s -> still one row and one send; request after cooldown -> first row `used_at` set, second row unused; 6th request in an hour (advance time via inserted `created_at`) -> no new row; uncarded bidder and unknown email -> no row, no send.
- [ ] **Step 2: Run.** `npm run test:integration -- request-bidder-recovery` Expected: PASS (needs Postgres on 5435).
- [ ] **Step 3: Gate and commit.** `npm run verify:fast`; `docs(bidders): document recovery request endpoint`.

---

# Slice S3: backend, redeem a link

### Task 7: Redeem usecase, db, module

**Files:**
- Create: `src/bidders/usecases/redeem-bidder-recovery/redeem-bidder-recovery.usecase.ts`, `.usecase.db.ts`, `.module.ts`
- Test: `redeem-bidder-recovery.usecase.spec.ts`, `redeem-bidder-recovery.usecase.db.spec.ts`

**Interfaces:**
- Consumes: `BidderRecoveryTokenService.hash`, `BidderTokenService.issue(id: BidderId, tokenVersion: number): Promise<IssuedBidderToken>`.
- Produces:
  - `RedeemBidderRecoveryUsecaseDb.consumeAndBumpVersion(tokenHash: BidderRecoveryTokenHash, now: Date): Promise<{ bidderId: string; tokenVersion: number } | null>`.
  - `RedeemBidderRecoveryUsecase.execute(input: { token: string }): Promise<RedeemBidderRecoveryResult>` with `RedeemBidderRecoveryResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date }`.
  - `RedeemBidderRecoveryModule` exports the usecase; imports `BidderRecoveryTokenModule`, `BidderTokenModule`.

- [ ] **Step 1: Write failing specs.**

```ts
describe('RedeemBidderRecoveryUsecase', () => {
  describe('when the link is unknown, used or expired', () => {
    it('rejects with bidder_recovery_link_invalid', async () => { /* db -> null; UnauthorizedError */ });
    it('does not issue a token', async () => {});
  });

  describe('when the link is valid', () => {
    it('hashes the raw token before the lookup', async () => {});
    it('issues the token at the bumped version', async () => { /* db -> { bidderId, tokenVersion: 3 }; issue called with (id, 3) */ });
    it('returns the token and its expiry', async () => {});
  });
});
```

DB spec (mocked prisma `$transaction`): when `updateMany` count is 0 -> `null` and no bidder update; when 1 -> `bidder.update` with `data: { tokenVersion: { increment: 1 } }` and the returned version.
- [ ] **Step 2: Run to verify failure.** `npx vitest run src/bidders/usecases/redeem-bidder-recovery` Expected: FAIL.
- [ ] **Step 3: Implement.** DB:

```ts
consumeAndBumpVersion(tokenHash: BidderRecoveryTokenHash, now: Date): Promise<ConsumedRecovery | null> {
  return this.prisma.$transaction(async (tx): Promise<ConsumedRecovery | null> => {
    const consumed = await tx.bidderRecoveryToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      return null;
    }

    const token = await tx.bidderRecoveryToken.findUniqueOrThrow({ where: { tokenHash }, select: { bidderId: true } });
    const bidder = await tx.bidder.update({
      where: { id: token.bidderId },
      data: { tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });

    return { bidderId: bidder.id, tokenVersion: bidder.tokenVersion };
  });
}
```

Usecase: hash, call db, `null` -> `this.logger.warn('Recovery link rejected: unknown, used or expired')` and `throw new UnauthorizedError('bidder_recovery_link_invalid')`; otherwise `issue(bidderId(consumed.bidderId), consumed.tokenVersion)`, info log with bidder id and version, return mapped result. The domain error filter already maps `UnauthorizedError` to 401 (confirm in `domain-error.filter.spec.ts`).
- [ ] **Step 4: Run to verify pass.** `npx vitest run src/bidders/usecases/redeem-bidder-recovery && npm run lint:arch` Expected: PASS.
- [ ] **Step 5: Commit**: `feat(bidders): add redeem bidder recovery usecase`.

### Task 8: DTO, delegate, route

**Files:**
- Create: `src/bidders/dto/redeem-bidder-recovery.dto.ts`
- Modify: `bidder.service.ts` + spec (`redeemRecovery(input: RedeemBidderRecoveryInput): Promise<RedeemBidderRecoveryResult>`), `bidder.controller.ts` + spec, `bidders.module.ts` (import `RedeemBidderRecoveryModule`), reuse `toBidderTokenResponse` from `bidder-token-response.ts`

**Interfaces:**
- Produces: `POST /bidders/recovery-redemptions` -> `201 BidderTokenResponse`.

- [ ] **Step 1: Write failing specs.** Controller: 201 with `{ bidderToken, bidderTokenExpiresAt }` ISO and `no-store`; service rejecting `UnauthorizedError('bidder_recovery_link_invalid')` -> 401 with that code; token of wrong length or characters -> 400 `validation_failed`; unknown extra field -> 400; 11th call in a minute -> 429. Service: delegates once.
- [ ] **Step 2: Run to verify failure.** `npx vitest run src/bidders/bidder.controller.spec.ts src/bidders/bidder.service.spec.ts` Expected: FAIL.
- [ ] **Step 3: Implement.**

```ts
export class RedeemBidderRecoveryDto {
  @IsString()
  @Length(43, 43)
  @Matches(/^[A-Za-z0-9_-]+$/)
  token!: string;
}
```

Controller `@Post('recovery-redemptions') @Throttle(RECOVERY_REDEMPTION_LIMIT) @Header('Cache-Control', 'no-store')` with `RECOVERY_REDEMPTION_LIMIT = { default: { limit: 10, ttl: 60_000 } }`, maps through `toBidderTokenResponse`.
- [ ] **Step 4: Run to verify pass.** `npx vitest run src/bidders` Expected: PASS.
- [ ] **Step 5: Commit**: `feat(bidders): add recovery redemption endpoint`.

### Task 9: Integration spec

**Files:**
- Create: `src/bidders/usecases/redeem-bidder-recovery/redeem-bidder-recovery.usecase.int.spec.ts` (real db classes, real `BidderTokenService`)
- Create (if missing): a combined flow case in the same file using `RequestBidderRecoveryUsecaseDb` to create the row

- [ ] **Step 1: Write the int spec.** Cases: valid token -> new token verifies with `ver = old + 1`, row `used_at` set, `bidders.token_version` incremented once; same token again -> 401 `bidder_recovery_link_invalid`, version unchanged; expired token -> 401, version unchanged; superseded token (second `issueToken` after the first) -> first 401, second works; a token issued before the redeem fails `assertCurrent` afterwards; two concurrent redeems of one token via `Promise.all` -> exactly one success and one 401, version bumped once; HYR-64 `ReissueBidderTokenUsecase` with the pre-recovery token no longer matters (not asserted); trigger unaffected (payment method unchanged -> exactly +1).
- [ ] **Step 2: Run.** `npm run test:integration -- redeem-bidder-recovery` Expected: PASS.
- [ ] **Step 3: Gate and commit.** `npm run verify:fast`; `test(bidders): cover bidder recovery against postgres`.

---

# Slice S4: web, request a link

### Task 10: `requestRecovery` and the `GuestCardCapture` affordance

**Files:**
- Modify: `web/src/lib/bidder/bidder-api.ts` + `bidder-api.spec.ts`, `web/src/lib/bidder/bidder-errors.ts` + `bidder-errors.spec.ts` (no new code needed for the request; keep `429` text), `web/src/lib/bidder/GuestCardCapture.svelte` + `GuestCardCapture.spec.ts`

**Interfaces:**
- Consumes: contract above.
- Produces: `BidderApi.requestRecovery(email: string): Promise<ApiResult<{ status: 'recovery_pending' }>>`; `GuestCardCapture` phase `recovery_requested`.

- [ ] **Step 1: Write failing specs.** Api: POSTs `${baseUrl}/bidders/recovery-requests` with JSON `{ email }`, no `x-bidder-token` header, returns the parsed body. Component, in the `token_required` phase: shows an "Email me a sign-in link" button; click calls `api.requestRecovery(email)` with the typed email; on ok shows the fixed copy "If this email has a saved card, a sign-in link is on its way. It expires in 15 minutes." (same copy for any email); on 429 shows the throttle message; button disabled while pending; no `createSetupIntent` call is made by the click.
- [ ] **Step 2: Run to verify failure.** `npm run test:workspaces` (or `npm test --workspace web -- bidder`) Expected: FAIL.
- [ ] **Step 3: Implement.** Add `requestRecovery` to the `BidderApi` interface and `createBidderApi` (reuse `sendJson`, `content-type` header only). Add `recovery_requested` to `Phase`, include it in the `showMessage` condition, add the secondary button under the existing `token_required` message, and a `requestLink()` handler following the style of `finalize()`.
- [ ] **Step 4: Run to verify pass, then gate.** `npm run verify:fast` Expected: PASS.
- [ ] **Step 5: Commit**: `feat(web): offer an emailed sign-in link to guests who lost their token`.

---

# Slice S5: web, redeem a link

### Task 11: `/bidder/recover` page

**Files:**
- Modify: `web/src/lib/bidder/bidder-api.ts` + spec (add `redeemRecovery`), `web/src/lib/bidder/bidder-errors.ts` + spec (add `bidder_recovery_link_invalid: 'This link has expired or was already used. Request a new one.'`)
- Create: `web/src/lib/bidder/BidderRecoverPanel.svelte`, `web/src/lib/bidder/BidderRecoverPanel.spec.ts`, `web/src/routes/bidder/recover/+page.svelte`

**Interfaces:**
- Consumes: contract above; `BidderTokenStore.set(token, expiresAt)`.
- Produces: `BidderApi.redeemRecovery(token: string): Promise<ApiResult<BidderTokenResponse>>`; `BidderRecoverPanel` props `{ api: BidderApi; tokenStore: BidderTokenStore; token: string | null }`.

- [ ] **Step 1: Write failing specs.** Api: POSTs `${baseUrl}/bidders/recovery-redemptions` with `{ token }`, no bidder header. Panel: with a token it renders the "Sign in on this device" button and makes NO request on mount (scanner safety); click -> `redeemRecovery(token)` once; ok -> `tokenStore.set(bidderToken, bidderTokenExpiresAt)`, `history.replaceState` removes the query, shows "You are signed in on this device."; `bidder_recovery_link_invalid` -> expired/used message and a link to `/dev/card` (request a new link; the real destination is follow-up F2), `tokenStore.set` not called; network error -> retry button that can click again; missing token -> invalid state without a request; double click while pending sends one request.
- [ ] **Step 2: Run to verify failure.** `npm test --workspace web -- bidder` Expected: FAIL.
- [ ] **Step 3: Implement.** Page builds `api`, `tokenStore` exactly like `web/src/routes/dev/card/+page.svelte` (`sessionStorage`, `VITE_API_BASE_URL`), reads `page.url.searchParams.get('token')` as in `verify-email/+page.svelte`, and renders `<svelte:head><meta name="referrer" content="no-referrer" /></svelte:head>`. No third-party scripts on the route.
- [ ] **Step 4: Run to verify pass, then gate.** `npm run verify:fast` Expected: PASS.
- [ ] **Step 5: Commit**: `feat(web): add bidder sign-in link page`.

---

## Self-review

- Spec coverage: D1 (Task 2), D2 (Task 2), D3 (Tasks 4, 7, 9), D4 (Tasks 7, 9), D5 (Tasks 4, 5), D6 (Task 4), D7 (Tasks 4, 5, 8), D8 (Tasks 2, 4), D9/D10 (Task 11), D11/D12 (Task 8), D13 (Task 3), D14 (Tasks 4, 7), D15 (Task 7), D16 (Tasks 10, 11). Follow-ups F1-F5 are tickets, not tasks.
- Type consistency: `BidderRecoveryTokenHash`, `BidderRecoveryTokenService.create/hash`, `BidderRecoveryConfig.ttlSeconds/webBaseUrl`, `bidderRecoveryMessage` and `consumeAndBumpVersion` are named identically in every task that uses them.
- Sizing: S1 ~260, S2 ~380, S3 ~330, S4 ~200, S5 ~230; all under the cap.
- Risks to confirm while building: that the `domain-error.filter` maps `UnauthorizedError` to 401 with the code as the message (HYR-64 relies on the same); that `ThrottlerGuard` per-route `@Throttle` works for the 202 route (same as setup-intents).

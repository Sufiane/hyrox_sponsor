# HYR-64 Bidder Token Reissue After Card Save Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the bidder who just saved a card exchange their stale token plus the setup intent client secret for a token carrying the current `token_version`, without weakening the version check.

**Architecture:** New gateway read `retrieveSetupIntent`; new usecase `reissue-bidder-token` (verifies old token, proves possession of the intent's client secret, checks customer/status/card, runs the existing idempotent `SyncPaymentMethodUsecase` inline when the webhook has not landed, re-reads, issues). Exposed as `POST /bidders/tokens`. Web `GuestCardCapture` calls it right after `confirmCardSetup` succeeds.

**Tech Stack:** NestJS (ESM), Prisma 6, Vitest + vitest-mock-extended, Stripe Node SDK, SvelteKit + Svelte 5 runes + Testing Library.

**Spec:** `docs/specs/2026-11-28-hyr-64-bidder-token-reissue-design.md`

## Proposed ticket / PR split (top of plan, per size budget)

| PR | Layer | Tasks | Est. lines | Depends on | Branch suggestion |
|---|---|---|---|---|---|
| docs | docs | spec + this plan | ~1_500 | none | `hyr-64` (docs commit) |
| A | backend | 1, 2 | ~190 | none | `hyr-64-a` |
| B | backend | 3, 4, 5, 6 | ~600 | A | `hyr-64-b` (stacked) |
| C | backend | 7, 8 | ~220 | B | `hyr-64-c` (stacked) |
| D | web | 9, 10 | ~250 | C contract (build in parallel against fakes, merge after C) | `hyr-64-d` |

Total ~1_260 lines of code + tests. A+B may merge into one PR (~790) if the reviewer prefers. Backend (A-C) and web (D) are independent to build: D only consumes the HTTP contract fixed in spec section 5 (D6) and uses a fake api in tests.

## Global Constraints

- Hexagonal: `*.usecase.ts` / `*.service.ts` never import Prisma (`lint:arch` enforces); `*.usecase.db.ts` is the only Prisma importer in the usecase folder.
- Call direction: controller -> `BidderService` (thin delegate) -> `ReissueBidderTokenUsecase` -> its db / gateway / `BidderTokenService` / `SyncPaymentMethodUsecase`. Never call `BidderService` from the usecase.
- Branded types: Stripe ids branded in `StripeAdapter` via validating constructors (`brandReturnedId`), never `as` outside db/adapter/tests.
- Errors: snake_case codes only. Ownership failures: `UnauthorizedException('bidder_token_required')`. `ConflictException('setup_intent_not_succeeded')`, `ConflictException('card_not_saved')`. Readable detail via the class `Logger` (`warn`), ids only. Never log a token or a client secret.
- Do not modify `src/bidders/bidder-token.service.ts` (conflicts with `hyr-11-c1`).
- Explicit return types on every function; no single-letter names; braces on every `if`; blank line before `if`/`for`/`return`/`throw` unless first in block; no nested function declarations; no `!!`; `readonly` constructor params; numeric separators for 5+ digits; no barrel files; no comments unless a non-obvious why.
- Tests: nested `describe('when ...')` per branch, `it` states only the outcome, shared setup in the `describe`'s `beforeEach`.
- No new dependencies.
- Commits: Conventional Commits, lowercase imperative, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage, do not commit the final PR state without the user's `/crit` go-ahead (user rule); per-task commits on the working branch are fine only if the coordinator says so.
- Verification commands: backend unit `npx vitest run <path>`; integration `npm run test:integration -- <path>` (needs Postgres on port 5435); web `npm test -w @hyrox-sponsor/web -- <path>`; full gate `npm run verify`.

---

## PR A: gateway read + client secret parser

### Task 1: `setupIntentIdFromClientSecret`

**Files:**
- Modify: `src/common/stripe-ids.ts`
- Test: `src/common/stripe-ids.spec.ts`

**Interfaces:**
- Produces: `setupIntentIdFromClientSecret(clientSecret: string): StripeSetupIntentId`, throws `InvalidValueError('stripe_setup_intent_client_secret_invalid')`.

- [ ] **Step 1: Write the failing test** (append to `stripe-ids.spec.ts`, import `setupIntentIdFromClientSecret`)

```ts
describe('setupIntentIdFromClientSecret', () => {
  describe('when the secret has the stripe shape', () => {
    it('returns the setup intent id prefix', () => {
      expect(setupIntentIdFromClientSecret('seti_1AbC_secret_XyZ')).toBe('seti_1AbC');
    });
  });

  describe.each([
    ['there is no secret marker', 'seti_1AbC'],
    ['the id part is empty', '_secret_XyZ'],
    ['the secret part is empty', 'seti_1AbC_secret_'],
    ['the prefix is not seti_', 'pi_1AbC_secret_XyZ'],
  ])('when %s', (_label, raw) => {
    it('throws stripe_setup_intent_client_secret_invalid', () => {
      expect(() => setupIntentIdFromClientSecret(raw)).toThrow(
        new InvalidValueError('stripe_setup_intent_client_secret_invalid'),
      );
    });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/common/stripe-ids.spec.ts` - expect FAIL (not exported).

- [ ] **Step 3: Implement** (append to `stripe-ids.ts`)

```ts
const CLIENT_SECRET_MARKER = '_secret_';

export function setupIntentIdFromClientSecret(clientSecret: string): StripeSetupIntentId {
  const markerAt = clientSecret.indexOf(CLIENT_SECRET_MARKER);

  if (markerAt <= 0 || markerAt + CLIENT_SECRET_MARKER.length >= clientSecret.length) {
    throw new InvalidValueError('stripe_setup_intent_client_secret_invalid');
  }

  try {
    return stripeSetupIntentId(clientSecret.slice(0, markerAt));
  } catch {
    throw new InvalidValueError('stripe_setup_intent_client_secret_invalid');
  }
}
```

- [ ] **Step 4: Run** the spec - expect PASS.
- [ ] **Step 5: Commit** `feat(stripe): derive setup intent id from client secret`.

### Task 2: `StripeGateway.retrieveSetupIntent`

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Produces (in `stripe-gateway.ts`):

```ts
export type SetupIntentStatus =
  'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'canceled' | 'succeeded';

export type SetupIntentSnapshot = {
  id: StripeSetupIntentId;
  clientSecret: string;
  status: SetupIntentStatus;
  customerId: StripeCustomerId | null;
  paymentMethodId: StripePaymentMethodId | null;
  paymentMethodTypes: readonly string[];
};

abstract retrieveSetupIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot>;
```

- [ ] **Step 1: Write the failing test.** In `stripe.adapter.spec.ts` add `setupIntentsRetrieve: vi.fn()` to `mocks` and `retrieve: mocks.setupIntentsRetrieve` to the fake `setupIntents`. Add:

```ts
describe('retrieveSetupIntent', () => {
  const SETUP_INTENT = stripeSetupIntentId('seti_123');

  function rawIntent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 'seti_123',
      client_secret: 'seti_123_secret_abc',
      status: 'succeeded',
      customer: 'cus_123',
      payment_method: 'pm_123',
      payment_method_types: ['card'],
      ...overrides,
    };
  }

  beforeEach(() => {
    mocks.setupIntentsRetrieve.mockResolvedValue(rawIntent());
  });

  it('retrieves the intent by id', async () => {
    await adapter.retrieveSetupIntent(SETUP_INTENT);

    expect(mocks.setupIntentsRetrieve).toHaveBeenCalledWith('seti_123');
  });

  it('returns a snapshot with branded ids', async () => {
    expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toEqual({
      id: stripeSetupIntentId('seti_123'),
      clientSecret: 'seti_123_secret_abc',
      status: 'succeeded',
      customerId: stripeCustomerId('cus_123'),
      paymentMethodId: stripePaymentMethodId('pm_123'),
      paymentMethodTypes: ['card'],
    });
  });

  describe('when customer and payment method come back expanded', () => {
    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockResolvedValue(
        rawIntent({ customer: { id: 'cus_456' }, payment_method: { id: 'pm_456' } }),
      );
    });

    it('reads their ids', async () => {
      expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toMatchObject({
        customerId: 'cus_456',
        paymentMethodId: 'pm_456',
      });
    });
  });

  describe('when customer and payment method are null', () => {
    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockResolvedValue(rawIntent({ customer: null, payment_method: null }));
    });

    it('returns null ids', async () => {
      expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toMatchObject({
        customerId: null,
        paymentMethodId: null,
      });
    });
  });

  describe('when the client secret is missing', () => {
    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockResolvedValue(rawIntent({ client_secret: null }));
    });

    it('throws StripeUnavailableError', async () => {
      await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
    });
  });

  describe('when stripe returns a malformed payment method id', () => {
    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockResolvedValue(rawIntent({ payment_method: 'card_1' }));
    });

    it('throws StripeUnavailableError', async () => {
      await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
    });
  });

  describe('when stripe rejects the request', () => {
    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockRejectedValue(
        Object.assign(new Error('No such setupintent'), { type: 'StripeInvalidRequestError' }),
      );
    });

    it('throws StripeRejectedError', async () => {
      await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeRejectedError);
    });
  });

  it('never logs the client secret', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    mocks.setupIntentsRetrieve.mockResolvedValue(rawIntent({ payment_method: 'card_1' }));

    await adapter.retrieveSetupIntent(SETUP_INTENT).catch(() => undefined);

    expect(JSON.stringify(error.mock.calls)).not.toContain('secret_abc');
  });
});
```

(Match the existing spec's `adapter` construction and logger-spy conventions in the file.)

- [ ] **Step 2: Run** `npx vitest run src/stripe/stripe.adapter.spec.ts` - expect FAIL.

- [ ] **Step 3: Implement.** Add the types + abstract method to `stripe-gateway.ts` (above). In `stripe.adapter.ts` import `SetupIntentSnapshot` and add:

```ts
async retrieveSetupIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot> {
  const intent = await this.call('retrieveSetupIntent', () => this.client.setupIntents.retrieve(setupIntentId));

  if (intent.client_secret == null) {
    this.logger.error(`Stripe setup intent ${intent.id} has no client secret`);

    throw new StripeUnavailableError();
  }

  const rawCustomerId = typeof intent.customer === 'string' ? intent.customer : (intent.customer?.id ?? null);
  const rawPaymentMethodId =
    typeof intent.payment_method === 'string' ? intent.payment_method : (intent.payment_method?.id ?? null);

  return {
    id: this.brandReturnedId('setup intent', intent.id, stripeSetupIntentId),
    clientSecret: intent.client_secret,
    status: intent.status,
    customerId: rawCustomerId == null ? null : this.brandReturnedId('customer', rawCustomerId, stripeCustomerId),
    paymentMethodId:
      rawPaymentMethodId == null
        ? null
        : this.brandReturnedId('payment method', rawPaymentMethodId, stripePaymentMethodId),
    paymentMethodTypes: intent.payment_method_types,
  };
}
```

Add `type StripeSetupIntentId` to the `stripe-ids` import. If `tsc` reports `Stripe.SetupIntent.Status` is not assignable to `SetupIntentStatus` (SDK added a member), widen the port union with the SDK's extra literal rather than casting.

- [ ] **Step 4: Run** the adapter spec, then `npm run typecheck` - expect PASS (all `StripeGateway` fakes in specs are `mockDeep` or `as unknown as StripeGateway`, so no other file breaks).
- [ ] **Step 5: Commit** `feat(stripe): add setup intent retrieval to the gateway`.

---

## PR B: reissue usecase

### Task 3: usecase db

**Files:**
- Create: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.usecase.db.ts`
- Test: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.usecase.db.spec.ts`

**Interfaces:**
- Produces: `ReissueBidderTokenUsecaseDb.findById(id: BidderId): Promise<Bidder | null>`.

- [ ] **Step 1: Write the failing test**

```ts
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

describe('ReissueBidderTokenUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReissueBidderTokenUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ReissueBidderTokenUsecaseDb(prisma);
  });

  describe('findById', () => {
    it('reads the row by id', async () => {
      const row = { id: 'bidder-1' };
      prisma.bidder.findUnique.mockResolvedValue(row as never);

      expect(await db.findById('bidder-1' as BidderId)).toBe(row);
      expect(prisma.bidder.findUnique).toHaveBeenCalledWith({ where: { id: 'bidder-1' } });
    });
  });
});
```

- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement**

```ts
import { Injectable } from '@nestjs/common';
import { Bidder } from '@prisma/client';
import type { BidderId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class ReissueBidderTokenUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: BidderId): Promise<Bidder | null> {
    return this.prisma.bidder.findUnique({ where: { id } });
  }
}
```

- [ ] **Step 4: Run** - PASS. Commit with Task 4.

### Task 4: `ReissueBidderTokenUsecase` + module

**Files:**
- Create: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.usecase.ts`
- Create: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.module.ts`
- Test: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.usecase.spec.ts`

**Interfaces:**
- Consumes: `setupIntentIdFromClientSecret` (Task 1), `StripeGateway.retrieveSetupIntent` / `SetupIntentSnapshot` (Task 2), `ReissueBidderTokenUsecaseDb.findById` (Task 3), `BidderTokenService.verify/issue`, `SyncPaymentMethodUsecase.execute(SyncPaymentMethodCommand)`.
- Produces:

```ts
export type ReissueBidderTokenInput = { bidderToken: string | undefined; setupIntentClientSecret: string };
export type ReissueBidderTokenResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date };
class ReissueBidderTokenUsecase { execute(input: ReissueBidderTokenInput): Promise<ReissueBidderTokenResult> }
class ReissueBidderTokenModule // exports ReissueBidderTokenUsecase
```

- [ ] **Step 1: Write the failing test**

```ts
import { ConflictException, Logger, UnauthorizedException } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderToken } from '../../../common/bidder-token';
import { InvalidValueError } from '../../../common/domain-error';
import type { BidderId } from '../../../common/ids';
import { StripeRejectedError, StripeUnavailableError } from '../../../common/stripe-errors';
import type { StripeCustomerId, StripePaymentMethodId, StripeSetupIntentId } from '../../../common/stripe-ids';
import type { SetupIntentSnapshot, StripeGateway } from '../../../stripe/stripe-gateway';
import type { BidderTokenService } from '../../bidder-token.service';
import type { SyncPaymentMethodUsecase } from '../sync-payment-method/sync-payment-method.usecase';
import { ReissueBidderTokenUsecase } from './reissue-bidder-token.usecase';
import type { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

describe('ReissueBidderTokenUsecase', () => {
  const id = 'bidder-1' as BidderId;
  const customerId = 'cus_1' as StripeCustomerId;
  const setupIntentId = 'seti_1' as StripeSetupIntentId;
  const paymentMethodId = 'pm_1' as StripePaymentMethodId;
  const secret = 'seti_1_secret_abc';
  const issuedToken = 'new.signed.token' as BidderToken;
  const expiresAt = new Date('2026-11-29T12:00:00Z');
  const input = { bidderToken: 'old.signed.token', setupIntentClientSecret: secret };
  let db: DeepMockProxy<ReissueBidderTokenUsecaseDb>;
  let gateway: DeepMockProxy<StripeGateway>;
  let tokens: DeepMockProxy<BidderTokenService>;
  let sync: DeepMockProxy<SyncPaymentMethodUsecase>;
  let warn: ReturnType<typeof vi.spyOn>;
  let usecase: ReissueBidderTokenUsecase;

  function row(overrides: Record<string, unknown> = {}): never {
    return {
      id,
      stripeCustomerId: customerId,
      defaultPaymentMethodId: null,
      tokenVersion: 0,
      ...overrides,
    } as never;
  }

  function intent(overrides: Partial<SetupIntentSnapshot> = {}): SetupIntentSnapshot {
    return {
      id: setupIntentId,
      clientSecret: secret,
      status: 'succeeded',
      customerId,
      paymentMethodId,
      paymentMethodTypes: ['card'],
      ...overrides,
    };
  }

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    db = mockDeep<ReissueBidderTokenUsecaseDb>();
    gateway = mockDeep<StripeGateway>();
    tokens = mockDeep<BidderTokenService>();
    sync = mockDeep<SyncPaymentMethodUsecase>();
    tokens.verify.mockResolvedValue({ bidderId: id, tokenVersion: 0 });
    tokens.issue.mockResolvedValue({ token: issuedToken, expiresAt });
    gateway.retrieveSetupIntent.mockResolvedValue(intent());
    db.findById.mockResolvedValueOnce(row()).mockResolvedValueOnce(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    sync.execute.mockResolvedValue('saved');
    usecase = new ReissueBidderTokenUsecase(db, gateway, tokens, sync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the webhook has not saved the card yet', () => {
    it('syncs the card from the setup intent', async () => {
      await usecase.execute(input);

      expect(sync.execute).toHaveBeenCalledWith({ setupIntentId, customerId, paymentMethodId });
    });

    it('issues a token with the re-read version', async () => {
      expect(await usecase.execute(input)).toEqual({ bidderToken: issuedToken, bidderTokenExpiresAt: expiresAt });
      expect(tokens.issue).toHaveBeenCalledWith(id, 1);
    });
  });

  describe('when the card from this setup intent is already saved', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    });

    it('does not sync', async () => {
      await usecase.execute(input);

      expect(sync.execute).not.toHaveBeenCalled();
    });

    it('issues a token with the current version', async () => {
      await usecase.execute(input);

      expect(tokens.issue).toHaveBeenCalledWith(id, 1);
    });
  });

  describe('when the token is rejected', () => {
    beforeEach(() => {
      tokens.verify.mockRejectedValue(new UnauthorizedException('bidder_token_required'));
    });

    it('rejects with bidder_token_required and never calls stripe', async () => {
      await expect(usecase.execute(input)).rejects.toThrow('bidder_token_required');
      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the client secret is malformed', () => {
    it('throws stripe_setup_intent_client_secret_invalid', async () => {
      await expect(usecase.execute({ ...input, setupIntentClientSecret: 'nope' })).rejects.toBeInstanceOf(
        InvalidValueError,
      );
    });
  });

  describe('when the token bidder no longer exists', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(null);
    });

    it('rejects with bidder_token_required and never calls stripe', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder has no stripe customer', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ stripeCustomerId: null }));
    });

    it('rejects with bidder_token_required and never calls stripe', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when stripe does not know the setup intent', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockRejectedValue(new StripeRejectedError());
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('when stripe is unavailable', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockRejectedValue(new StripeUnavailableError());
    });

    it('propagates the error and issues nothing', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      expect(tokens.issue).not.toHaveBeenCalled();
    });
  });

  describe('when the client secret does not match', () => {
    it('rejects with bidder_token_required and never logs either secret', async () => {
      await expect(usecase.execute({ ...input, setupIntentClientSecret: 'seti_1_secret_forged' })).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret_');
    });
  });

  describe('when the setup intent belongs to another customer', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ customerId: 'cus_other' as StripeCustomerId }));
    });

    it('rejects with bidder_token_required and does not sync', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(sync.execute).not.toHaveBeenCalled();
    });
  });

  describe('when the setup intent is not card-only', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ paymentMethodTypes: ['card', 'link'] }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('when the setup intent has not succeeded', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ status: 'requires_action' }));
    });

    it('rejects with setup_intent_not_succeeded and does not sync', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('setup_intent_not_succeeded'));
      expect(sync.execute).not.toHaveBeenCalled();
    });
  });

  describe('when the setup intent has no payment method', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ paymentMethodId: null }));
    });

    it('rejects with setup_intent_not_succeeded', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('setup_intent_not_succeeded'));
    });
  });

  describe('when another card was saved first', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: 'pm_squatter', tokenVersion: 1 }));
    });

    it('rejects with bidder_token_required and issues nothing', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(tokens.issue).not.toHaveBeenCalled();
    });
  });

  describe('when the sync could not save any card', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row());
      sync.execute.mockResolvedValue('invalid_card_data');
    });

    it('rejects with card_not_saved', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('card_not_saved'));
    });
  });

  describe('when the bidder disappears during the sync', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/bidders/usecases/reissue-bidder-token` - FAIL.

- [ ] **Step 3: Implement the usecase** (no `@prisma/client` import: the row type is derived from the db method)

```ts
import { timingSafeEqual } from 'node:crypto';
import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { BidderToken } from '../../../common/bidder-token';
import type { BidderId } from '../../../common/ids';
import { StripeRejectedError } from '../../../common/stripe-errors';
import {
  setupIntentIdFromClientSecret,
  stripeCustomerId,
  type StripeCustomerId,
  type StripePaymentMethodId,
  type StripeSetupIntentId,
} from '../../../common/stripe-ids';
import { StripeGateway, type SetupIntentSnapshot } from '../../../stripe/stripe-gateway';
import { BidderTokenService } from '../../bidder-token.service';
import {
  SyncPaymentMethodUsecase,
  type SyncPaymentMethodCommand,
} from '../sync-payment-method/sync-payment-method.usecase';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

type BidderRecord = NonNullable<Awaited<ReturnType<ReissueBidderTokenUsecaseDb['findById']>>>;

export type ReissueBidderTokenInput = { bidderToken: string | undefined; setupIntentClientSecret: string };

export type ReissueBidderTokenResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date };

@Injectable()
export class ReissueBidderTokenUsecase {
  private readonly logger = new Logger(ReissueBidderTokenUsecase.name);

  constructor(
    private readonly db: ReissueBidderTokenUsecaseDb,
    private readonly gateway: StripeGateway,
    private readonly tokens: BidderTokenService,
    private readonly syncPaymentMethod: SyncPaymentMethodUsecase,
  ) {}

  async execute(input: ReissueBidderTokenInput): Promise<ReissueBidderTokenResult> {
    const verified = await this.tokens.verify(input.bidderToken);
    const setupIntentId = setupIntentIdFromClientSecret(input.setupIntentClientSecret);
    const bidder = await this.db.findById(verified.bidderId);

    if (bidder === null) {
      throw this.reject(`token bidder ${verified.bidderId} not found`);
    }

    if (bidder.stripeCustomerId == null) {
      throw this.reject(`bidder ${verified.bidderId} has no Stripe customer`);
    }

    const customerId = stripeCustomerId(bidder.stripeCustomerId);
    const intent = await this.retrieveIntent(setupIntentId);
    const paymentMethodId = this.confirmedPaymentMethod(intent, input.setupIntentClientSecret, customerId, verified.bidderId);
    const current = await this.ensureCardSaved(verified.bidderId, bidder, { setupIntentId, customerId, paymentMethodId });

    this.assertSavedCard(current, paymentMethodId, setupIntentId);

    const issued = await this.tokens.issue(verified.bidderId, current.tokenVersion);

    this.logger.log(`Reissued bidder token for ${verified.bidderId} at version ${current.tokenVersion}`);

    return { bidderToken: issued.token, bidderTokenExpiresAt: issued.expiresAt };
  }

  private async retrieveIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot> {
    try {
      return await this.gateway.retrieveSetupIntent(setupIntentId);
    } catch (error) {
      if (error instanceof StripeRejectedError) {
        throw this.reject(`setup intent ${setupIntentId} rejected by Stripe`);
      }

      throw error;
    }
  }

  private confirmedPaymentMethod(
    intent: SetupIntentSnapshot,
    clientSecret: string,
    customerId: StripeCustomerId,
    id: BidderId,
  ): StripePaymentMethodId {
    if (!this.secretsMatch(intent.clientSecret, clientSecret)) {
      throw this.reject(`client secret mismatch for setup intent ${intent.id}`);
    }

    if (intent.customerId !== customerId) {
      throw this.reject(`setup intent ${intent.id} belongs to ${intent.customerId ?? 'no customer'}, not bidder ${id}`);
    }

    if (intent.paymentMethodTypes.length !== 1 || intent.paymentMethodTypes[0] !== 'card') {
      this.logger.error(`Setup intent ${intent.id} for bidder ${id} is not card-only`);

      throw new UnauthorizedException('bidder_token_required');
    }

    if (intent.status !== 'succeeded' || intent.paymentMethodId == null) {
      this.logger.warn(`Setup intent ${intent.id} for bidder ${id} is ${intent.status}, token not reissued`);

      throw new ConflictException('setup_intent_not_succeeded');
    }

    return intent.paymentMethodId;
  }

  private async ensureCardSaved(
    id: BidderId,
    bidder: BidderRecord,
    command: SyncPaymentMethodCommand,
  ): Promise<BidderRecord> {
    if (bidder.defaultPaymentMethodId != null) {
      return bidder;
    }

    const outcome = await this.syncPaymentMethod.execute(command);

    this.logger.debug(`Inline sync of setup intent ${command.setupIntentId} for bidder ${id}: ${outcome}`);

    const current = await this.db.findById(id);

    if (current === null) {
      throw this.reject(`bidder ${id} disappeared during card sync`);
    }

    return current;
  }

  private assertSavedCard(
    current: BidderRecord,
    paymentMethodId: StripePaymentMethodId,
    setupIntentId: StripeSetupIntentId,
  ): void {
    if (current.defaultPaymentMethodId == null) {
      this.logger.error(`Bidder ${current.id} still has no card after syncing setup intent ${setupIntentId}`);

      throw new ConflictException('card_not_saved');
    }

    if (current.defaultPaymentMethodId !== paymentMethodId) {
      throw this.reject(`bidder ${current.id} saved card is not the card from setup intent ${setupIntentId}`);
    }
  }

  private secretsMatch(expected: string, received: string): boolean {
    const expectedBytes = Buffer.from(expected, 'utf8');
    const receivedBytes = Buffer.from(received, 'utf8');

    return expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes);
  }

  private reject(reason: string): UnauthorizedException {
    this.logger.warn(`Bidder token reissue rejected: ${reason}`);

    return new UnauthorizedException('bidder_token_required');
  }
}
```

- [ ] **Step 4: Module**

```ts
import { Module } from '@nestjs/common';
import { StripeModule } from '../../../stripe/stripe.module';
import { BidderTokenModule } from '../../bidder-token.module';
import { SyncPaymentMethodModule } from '../sync-payment-method/sync-payment-method.module';
import { ReissueBidderTokenUsecase } from './reissue-bidder-token.usecase';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

@Module({
  imports: [StripeModule, BidderTokenModule, SyncPaymentMethodModule],
  providers: [ReissueBidderTokenUsecase, ReissueBidderTokenUsecaseDb],
  exports: [ReissueBidderTokenUsecase],
})
export class ReissueBidderTokenModule {}
```

- [ ] **Step 5: Run** the usecase folder specs + `npm run lint:arch` + `npm run lint` - PASS.
- [ ] **Step 6: Commit** `feat(bidders): add bidder token reissue usecase`.

### Task 5: `BidderService.reissueToken` delegate + wiring

**Files:**
- Modify: `src/bidders/bidder.service.ts`, `src/bidders/bidders.module.ts`
- Test: `src/bidders/bidder.service.spec.ts`

**Interfaces:**
- Produces: `BidderService.reissueToken(input: ReissueBidderTokenInput): Promise<ReissueBidderTokenResult>`.

- [ ] **Step 1: Failing test** - in `bidder.service.spec.ts`, add a `mockDeep<ReissueBidderTokenUsecase>()` to the service constructor (4th arg) and:

```ts
describe('reissueToken', () => {
  describe('when called', () => {
    it('delegates to the usecase', async () => {
      const result = { bidderToken: 'new.signed.token' as BidderToken, bidderTokenExpiresAt: new Date('2026-11-29T00:00:00Z') };
      const input = { bidderToken: 'old.signed.token', setupIntentClientSecret: 'seti_1_secret_abc' };
      reissueUsecase.execute.mockResolvedValue(result);

      expect(await service.reissueToken(input)).toBe(result);
      expect(reissueUsecase.execute).toHaveBeenCalledWith(input);
    });
  });
});
```

- [ ] **Step 2: Run** - FAIL.
- [ ] **Step 3: Implement** - constructor gains `private readonly reissueBidderTokenUsecase: ReissueBidderTokenUsecase`; method:

```ts
reissueToken(input: ReissueBidderTokenInput): Promise<ReissueBidderTokenResult> {
  return this.reissueBidderTokenUsecase.execute(input);
}
```

`BiddersModule.imports` adds `ReissueBidderTokenModule`.
- [ ] **Step 4: Run** `npx vitest run src/bidders` and `npm run typecheck` - PASS.
- [ ] **Step 5: Commit** `feat(bidders): expose token reissue on the bidder service`.

### Task 6: Postgres integration spec

**Files:**
- Test: `src/bidders/usecases/reissue-bidder-token/reissue-bidder-token.usecase.int.spec.ts`

Wiring (pattern of `create-payment-setup.usecase.int.spec.ts` and `sync-payment-method.usecase.int.spec.ts`): throwaway DB; `tokens = new BidderTokenService(new JwtService({ secret: SECRET }), { ttlSeconds: 900 })`; fake gateway `{ retrieveSetupIntent, retrievePaymentMethod } as unknown as StripeGateway` backed by two maps (`intentsById`, `ownerByPaymentMethod`); real `SyncPaymentMethodUsecase(new SyncPaymentMethodUsecaseDb(prisma), gateway)`; real `ReissueBidderTokenUsecase(new ReissueBidderTokenUsecaseDb(prisma), gateway, tokens, sync)`. Helper `seedBidder(email, customer)` creates the row and returns `{ id, oldToken }` where `oldToken = (await tokens.issue(id, 0)).token`. Helper `succeededIntent(name, customer, pm)` registers `{ id: seti_<name>, clientSecret: seti_<name>_secret_ok, status: 'succeeded', customerId, paymentMethodId, paymentMethodTypes: ['card'] }` and the pm owner, returns the client secret.

- [ ] **Step 1: Write the scenarios**

```ts
describe('when the webhook has not landed', () => {
  it('saves the card inline and issues a token at version 1', async () => {
    const { id, oldToken } = await seedBidder('inline@x.com', 'cus_inline');
    const secret = succeededIntent('inline', 'cus_inline', 'pm_inline');

    const result = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

    expect(await tokens.verify(result.bidderToken)).toEqual({ bidderId: id, tokenVersion: 1 });
    expect(await prisma.bidder.findUniqueOrThrow({ where: { id } })).toMatchObject({
      defaultPaymentMethodId: 'pm_inline',
      tokenVersion: 1,
    });
  });
});

describe('when the webhook already saved the card', () => {
  it('does not bump the version again', async () => {
    const { id, oldToken } = await seedBidder('landed@x.com', 'cus_landed');
    const secret = succeededIntent('landed', 'cus_landed', 'pm_landed');
    await sync.execute({ setupIntentId: stripeSetupIntentId('seti_landed'), customerId: stripeCustomerId('cus_landed'), paymentMethodId: stripePaymentMethodId('pm_landed') });

    const result = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

    expect((await tokens.verify(result.bidderToken)).tokenVersion).toBe(1);
    expect((await prisma.bidder.findUniqueOrThrow({ where: { id } })).tokenVersion).toBe(1);
  });
});

describe('when a squatter presents their own later setup intent', () => {
  it('is rejected and the owner card stays', async () => {
    const { id, oldToken } = await seedBidder('squat@x.com', 'cus_squat');
    const ownerSecret = succeededIntent('owner', 'cus_squat', 'pm_owner');
    const squatterSecret = succeededIntent('squatter', 'cus_squat', 'pm_squatter');
    await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: ownerSecret });

    await expect(usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: squatterSecret })).rejects.toThrow(
      'bidder_token_required',
    );
    expect(await prisma.bidder.findUniqueOrThrow({ where: { id } })).toMatchObject({
      defaultPaymentMethodId: 'pm_owner',
      tokenVersion: 1,
    });
  });
});

describe('when the exchange is replayed', () => {
  it('returns another token at the same version', async () => {
    const { oldToken } = await seedBidder('replay@x.com', 'cus_replay');
    const secret = succeededIntent('replay', 'cus_replay', 'pm_replay');

    await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });
    const second = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

    expect((await tokens.verify(second.bidderToken)).tokenVersion).toBe(1);
  });
});

describe('when the webhook sync and the exchange run concurrently', () => {
  it('bumps the version once', async () => {
    const { id, oldToken } = await seedBidder('race@x.com', 'cus_race');
    const secret = succeededIntent('race', 'cus_race', 'pm_race');

    await Promise.all([
      usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret }),
      sync.execute({ setupIntentId: stripeSetupIntentId('seti_race'), customerId: stripeCustomerId('cus_race'), paymentMethodId: stripePaymentMethodId('pm_race') }),
    ]);

    expect((await prisma.bidder.findUniqueOrThrow({ where: { id } })).tokenVersion).toBe(1);
  });
});

describe('when the old token is used against the version check afterwards', () => {
  it('still carries version 0', async () => {
    const { oldToken } = await seedBidder('stale@x.com', 'cus_stale');
    const secret = succeededIntent('stale', 'cus_stale', 'pm_stale');

    await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

    expect((await tokens.verify(oldToken)).tokenVersion).toBe(0);
  });
});
```

- [ ] **Step 2: Run** `npm run test:integration -- src/bidders/usecases/reissue-bidder-token` - PASS (tests characterise code from Tasks 3-5; if one fails, fix the usecase, not the test).
- [ ] **Step 3: Commit** `test(bidders): cover token reissue against postgres`.

PR B ends here (~600 lines). Run `npm run verify` before handing to QA.

---

## PR C: HTTP endpoint

### Task 7: `POST /bidders/tokens`

**Files:**
- Create: `src/bidders/dto/reissue-bidder-token.dto.ts`
- Create: `src/bidders/bidder-token-response.ts`, Test: `src/bidders/bidder-token-response.spec.ts`
- Modify: `src/bidders/bidder.controller.ts`
- Test: `src/bidders/bidder.controller.spec.ts`

**Interfaces:**
- Consumes: `BidderService.reissueToken` (Task 5).
- Produces: HTTP contract `POST /bidders/tokens`, header `X-Bidder-Token`, body `{ setupIntentClientSecret }`, `201 { bidderToken, bidderTokenExpiresAt }`, `Cache-Control: no-store`.

- [ ] **Step 1: Failing tests.** `bidder-token-response.spec.ts`:

```ts
import type { BidderToken } from '../common/bidder-token';
import { toBidderTokenResponse } from './bidder-token-response';

describe('toBidderTokenResponse', () => {
  it('serialises the expiry as ISO', () => {
    expect(
      toBidderTokenResponse({
        bidderToken: 'new.signed.token' as BidderToken,
        bidderTokenExpiresAt: new Date('2026-11-29T12:00:00.000Z'),
      }),
    ).toEqual({ bidderToken: 'new.signed.token', bidderTokenExpiresAt: '2026-11-29T12:00:00.000Z' });
  });
});
```

`bidder.controller.spec.ts`: change `startApp(createPaymentSetup)` to `startApp(service: { createPaymentSetup: Mock; reissueToken: Mock })` with `{ provide: BidderService, useValue: service }`; add `reissueToken = vi.fn().mockResolvedValue({ bidderToken: 'new.signed.token', bidderTokenExpiresAt: new Date('2026-11-29T12:00:00.000Z') })` in `beforeEach`; add a `postToken(baseUrl, body, headers)` helper hitting `/bidders/tokens`. Add:

```ts
describe('POST /bidders/tokens', () => {
  const body = { setupIntentClientSecret: 'seti_1AbC_secret_XyZ' };

  describe('when the request is valid', () => {
    it('returns 201 with the token and no-store', async () => {
      const response = await postToken(baseUrl, body, { 'X-Bidder-Token': 'old.token.value' });

      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({
        bidderToken: 'new.signed.token',
        bidderTokenExpiresAt: '2026-11-29T12:00:00.000Z',
      });
      expect(reissueToken).toHaveBeenCalledWith({
        bidderToken: 'old.token.value',
        setupIntentClientSecret: 'seti_1AbC_secret_XyZ',
      });
    });
  });

  describe('when the client secret has the wrong shape', () => {
    it('returns 400 validation_failed without calling the service', async () => {
      const response = await postToken(baseUrl, { setupIntentClientSecret: 'pi_1_secret_x' });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      expect(reissueToken).not.toHaveBeenCalled();
    });
  });

  describe('when the body has an unknown field', () => {
    it('returns 400 validation_failed', async () => {
      const response = await postToken(baseUrl, { ...body, bidderId: 'bidder-1' });

      expect(response.status).toBe(400);
    });
  });

  describe('when the service rejects with bidder_token_required', () => {
    beforeEach(() => {
      reissueToken.mockRejectedValue(new UnauthorizedException('bidder_token_required'));
    });

    it('returns 401 with the code', async () => {
      const response = await postToken(baseUrl, body);

      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ message: 'bidder_token_required' });
    });
  });

  describe('when the service rejects with setup_intent_not_succeeded', () => {
    beforeEach(() => {
      reissueToken.mockRejectedValue(new ConflictException('setup_intent_not_succeeded'));
    });

    it('returns 409 with the code', async () => {
      const response = await postToken(baseUrl, body);

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ message: 'setup_intent_not_succeeded' });
    });
  });

  describe('when one client exceeds the limit', () => {
    it('returns 429 on the eleventh call in a minute', async () => {
      const statuses: number[] = [];

      for (let i = 0; i < 11; i++) {
        statuses.push((await postToken(baseUrl, body, { 'X-Forwarded-For': '203.0.113.9' })).status);
      }

      expect(statuses.slice(0, 10).every((status) => status === 201)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/bidders/bidder.controller.spec.ts src/bidders/bidder-token-response.spec.ts` - FAIL.

- [ ] **Step 3: Implement.**

`dto/reissue-bidder-token.dto.ts`:

```ts
import { IsString, Matches, MaxLength } from 'class-validator';

const CLIENT_SECRET_MAX_LENGTH = 255;
const CLIENT_SECRET_PATTERN = /^seti_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/;

export class ReissueBidderTokenDto {
  @IsString()
  @MaxLength(CLIENT_SECRET_MAX_LENGTH)
  @Matches(CLIENT_SECRET_PATTERN)
  setupIntentClientSecret!: string;
}
```

`bidder-token-response.ts`:

```ts
import type { BidderToken } from '../common/bidder-token';
import type { ReissueBidderTokenResult } from './usecases/reissue-bidder-token/reissue-bidder-token.usecase';

export type BidderTokenResponse = { bidderToken: BidderToken; bidderTokenExpiresAt: string };

export function toBidderTokenResponse(result: ReissueBidderTokenResult): BidderTokenResponse {
  return { bidderToken: result.bidderToken, bidderTokenExpiresAt: result.bidderTokenExpiresAt.toISOString() };
}
```

Controller additions:

```ts
const TOKEN_REISSUE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Post('tokens')
@Throttle(TOKEN_REISSUE_LIMIT)
@Header('Cache-Control', 'no-store')
async reissueToken(
  @Body() body: ReissueBidderTokenDto,
  @Headers('x-bidder-token') bidderToken: string | undefined,
): Promise<BidderTokenResponse> {
  const result = await this.service.reissueToken({ bidderToken, setupIntentClientSecret: body.setupIntentClientSecret });

  return toBidderTokenResponse(result);
}
```

- [ ] **Step 4: Run** the two specs - PASS.
- [ ] **Step 5: Commit** `feat(bidders): add bidder token reissue endpoint`.

### Task 8: README

**Files:** Modify `README.md` (new section after "Bidder card sync (HYR-60)").

- [ ] **Step 1:** Add section "Bidder token reissue (HYR-64)": route, header (old token, version not checked), body, `201` shape + `no-store`, checks summary (secret, customer, card-only, succeeded, saved card equals the intent's card; inline sync when the webhook has not landed), error table (400 `validation_failed` / `stripe_setup_intent_client_secret_invalid`, 401 `bidder_token_required`, 409 `setup_intent_not_succeeded` / `card_not_saved`, 429, 502 `stripe_unavailable` / `stripe_misconfigured`), throttle 10/min/IP, replayable within the old token's TTL, spec link. In the HYR-59 section, replace the "locked out until HYR-62" wording for card owners with a pointer to this section.
- [ ] **Step 2:** `npm run verify` - PASS.
- [ ] **Step 3: Commit** `docs(bidders): document bidder token reissue`.

---

## PR D: web finalize step

### Task 9: api client + error messages

**Files:**
- Modify: `web/src/lib/bidder/bidder-api.ts`, `web/src/lib/bidder/bidder-errors.ts`
- Test: `web/src/lib/bidder/bidder-api.spec.ts`, `web/src/lib/bidder/bidder-errors.spec.ts`

**Interfaces:**
- Produces:

```ts
export interface BidderTokenResponse { bidderToken: string; bidderTokenExpiresAt: string }
// BidderApi gains:
reissueToken(setupIntentClientSecret: string, token: string | null): Promise<ApiResult<BidderTokenResponse>>;
```

- [ ] **Step 1: Failing tests** (`bidder-api.spec.ts`):

```ts
describe('reissueToken', () => {
  beforeEach(() => {
    fetchImpl.mockResolvedValue(
      jsonResponse({ bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' }, 201),
    );
  });

  describe('when a token is stored', () => {
    it('posts the client secret with the token header', async () => {
      await createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', 'o.l.d');

      expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-bidder-token': 'o.l.d' },
        body: JSON.stringify({ setupIntentClientSecret: 'seti_1_secret_x' }),
      });
    });
  });

  describe('when no token is stored', () => {
    it('omits the token header', async () => {
      await createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', null);

      expect(fetchImpl.mock.calls[0][1]).toMatchObject({ headers: { 'content-type': 'application/json' } });
    });
  });

  describe('when the server rejects', () => {
    beforeEach(() => {
      fetchImpl.mockResolvedValue(jsonResponse({ message: 'bidder_token_required' }, 401));
    });

    it('returns the error code', async () => {
      await expect(
        createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', 'o.l.d'),
      ).resolves.toEqual({ ok: false, status: 401, code: 'bidder_token_required' });
    });
  });
});
```

`bidder-errors.spec.ts`: `setup_intent_not_succeeded` -> "Your card is still being confirmed. Try again in a moment."; `card_not_saved` -> "We could not save this card. Try a different card."

- [ ] **Step 2: Run** `npm test -w @hyrox-sponsor/web -- src/lib/bidder` - FAIL.
- [ ] **Step 3: Implement.** Extract the header-building into a module-level function `bidderHeaders(token: string | null): Record<string, string>` (used by both methods). Add `reissueToken` posting `{ setupIntentClientSecret }` to `${baseUrl}/bidders/tokens`. Add the two messages to `MESSAGES`.
- [ ] **Step 4: Run** - PASS.
- [ ] **Step 5: Commit** `feat(web): add bidder token reissue client`.

### Task 10: `GuestCardCapture` finalize step

**Files:**
- Modify: `web/src/lib/bidder/GuestCardCapture.svelte`
- Test: `web/src/lib/bidder/GuestCardCapture.spec.ts`

**Interfaces:**
- Consumes: `BidderApi.reissueToken` (Task 9), `BidderTokenStore.get/set`.

- [ ] **Step 1: Failing tests.** In the spec, add `let reissueToken: Mock<BidderApi['reissueToken']>;`, default `vi.fn<BidderApi['reissueToken']>().mockResolvedValue({ ok: true, value: { bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' } })`, and render with `api: { createSetupIntent, reissueToken }`. Make `tokenStore.get` return what `set` stored (`let stored: string | null = null; get: vi.fn(() => stored), set: vi.fn((token: string) => { stored = token; })`). Add helper `saveTheCard()` = submit email + click "Save card".

```ts
describe('when the card is saved', () => {
  it('exchanges the setup token for a fresh one', async () => {
    renderComponent();
    await saveTheCard();

    await waitFor(() => expect(reissueToken).toHaveBeenCalledWith('seti_secret', 'a.b.c'));
    expect(tokenStore.set).toHaveBeenLastCalledWith('n.e.w', '2026-11-29T00:00:00.000Z');
  });

  it('shows the brand and last four digits', async () => {
    renderComponent();
    await saveTheCard();

    expect(await screen.findByText('Card saved: visa ending 4242')).toBeInTheDocument();
  });
});

describe('when the token exchange is rejected', () => {
  beforeEach(() => {
    reissueToken.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });
  });

  it('shows the terminal message with no retry', async () => {
    renderComponent();
    await saveTheCard();

    expect(await screen.findByRole('alert')).toHaveTextContent('already has a saved card');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('when the token exchange fails', () => {
  beforeEach(() => {
    reissueToken.mockResolvedValueOnce({ ok: false, status: 502, code: 'stripe_unavailable' });
  });

  it('says the card is saved and offers a retry', async () => {
    renderComponent();
    await saveTheCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your card is saved, but we could not finish signing you in.',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('retry only repeats the exchange', async () => {
    renderComponent();
    await saveTheCard();

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(reissueToken).toHaveBeenCalledTimes(2));
    expect(createSetupIntent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Card saved: visa ending 4242')).toBeInTheDocument();
  });
});
```

Existing "when the card is saved" test asserting `saveCard` args stays.

- [ ] **Step 2: Run** `npm test -w @hyrox-sponsor/web -- src/lib/bidder/GuestCardCapture.spec.ts` - FAIL.
- [ ] **Step 3: Implement** in `GuestCardCapture.svelte`:
  - `Phase` adds `'finalizing' | 'finalize_failed'`.
  - Constant `FINALIZE_FAILED_MESSAGE = 'Your card is saved, but we could not finish signing you in.'`.
  - In `save()` success branch: `savedCard = { brand: outcome.brand, last4: outcome.last4 }; phase = 'finalizing'; await finalize();` (replace `phase = 'saved'`).
  - New function:

```ts
async function finalize(): Promise<void> {
  phase = 'finalizing';
  message = null;

  const result = await api.reissueToken(clientSecret, tokenStore.get());

  if (destroyed) {
    return;
  }

  if (result.ok) {
    tokenStore.set(result.value.bidderToken, result.value.bidderTokenExpiresAt);
    phase = 'saved';

    return;
  }

  if (result.code === 'bidder_token_required') {
    fail('token_required', bidderErrorMessage(result.code));

    return;
  }

  fail('finalize_failed', FINALIZE_FAILED_MESSAGE);
}
```

  - `showMessage` includes `finalize_failed`. Markup: while `phase === 'finalizing'` show `<p class="text-sm">Finishing up…</p>`; the "Try again" button renders for `finalize_failed` too, with `onclick` calling `finalize()` when `phase === 'finalize_failed'` and `start()` otherwise (two separate `{#if}` buttons, same label).
- [ ] **Step 4: Run** the web bidder specs, `npm run typecheck:workspaces`, `npm run lint`, `npm run format:check` - PASS.
- [ ] **Step 5: Commit** `feat(web): refresh bidder token after card save`.

---

## Self-review notes

- Spec coverage: D1 (Task 4 `secretsMatch`, Task 1 parser), D2 (Task 4 uses `verify` only, no version compare), D3 order (Task 4 `execute`), D4 inline sync (Task 4 `ensureCardSaved`, Task 6 race/landed cases), D5 composition (Task 4 module imports `SyncPaymentMethodModule`), D6/D7/D12 (Task 7), D8 codes (Tasks 4, 7), D9 replay (Task 6), D10 gateway (Task 2), D13 token service untouched (Global Constraints), D14 web (Tasks 9-10), README (Task 8).
- Type names used consistently: `ReissueBidderTokenInput`, `ReissueBidderTokenResult`, `SetupIntentSnapshot`, `BidderTokenResponse` (backend in `bidder-token-response.ts`, web in `bidder-api.ts`, separate packages).

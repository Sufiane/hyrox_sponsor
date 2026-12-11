# HYR-71 Payment Reconciliation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the payment states the close job can miss: late or double close charges, orphaned and unreleased holds, and missed `payment_intent.*` changes.

**Architecture:** Settlement prevents double charges by looking up an earlier close charge before charging again. A hourly sweep over `paymentIntents.list` and a platform webhook handler share one pure decision function; they only cancel holds, repair `VOIDED` rows and log.

**Tech Stack:** NestJS 12 (ESM), Prisma 6, `stripe` 23.1.0, `@nestjs/schedule`, Vitest 5, `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-07-hyr-71-payment-reconciliation-design.md` (read it first).

## Proposed ticket split

Estimated ~2,450 changed lines including tests (docs excluded). Over the ~800 cap. Backend only, one actor (system jobs on bidder payments), no schema change.

| PR | Content | Tasks | Est. lines | Depends on |
|---|---|---|---|---|
| docs | spec + plan | - | docs only | none |
| 1 cleanup | delete `hasActiveAuthorization` | 1 | ~80 (deletions) | none |
| 2 no double charge | `processing` outcome, earlier-charge lookup | 2, 3 | ~650 | none |
| 3 intent reads | `listIntents`, `retrieveIntent`, reconcile db | 4, 5 | ~500 | PR 2 |
| 4 decision | decision function + reconciler | 6, 7 | ~550 | PR 3 |
| 5 sweep | usecase, task, env, wiring, README | 8 | ~420 | PR 4 |
| 6 webhooks | handler, runbook, README | 9 | ~250 | PR 5 |

PR 1 can run in parallel with everything. PRs 2 to 6 are sequential (stacked). PR 2 alone closes the double-charge and late-charge gaps, so it should ship first.

Suggested sub-tickets: one per PR. Follow-ups that stay separate tickets: HYR-25 alerts, finishing HYR-70 wiring, staff refund runbook.

PR #97 (HYR-15) conflicts textually with PRs 2, 3 and 5 (gateway, adapter, adapter spec, `auction.service.ts`, `auctions.module.ts`, README). Prefer merging #97 first.

## Global Constraints

- Only `*.db.ts` imports Prisma; only `src/stripe/stripe.adapter.ts` imports `stripe` (`npm run lint:arch`).
- Explicit return types on every function and method. No single-letter names. No inline `if`. Blank line before `if` / `for` / `return` / `throw` unless first in block. `readonly` constructor properties. Numeric separators on 5+ digit literals.
- No barrel files. No comments unless the why is non-obvious. No new dependencies (any added must be pinned exactly).
- Branded types for ids and `Cents`; brand external data in the adapter and `*.db.ts` only.
- Error messages and log codes are snake_case.
- Tests: nested `describe('when ...')` per condition, short `it` titles.
- Sweep and webhooks never charge, capture, refund, change an auction outcome or bid status, or write `CAPTURED` / `REFUNDED` / `FAILED`.
- Conventional commits. Stage and stop for the user's review before every commit; commit only after their go-ahead. Move the Linear ticket to In Progress before starting, In Review once staged.
- Verify each PR with `npm run verify` and, for db specs, `docker compose up -d` then `npm run test:integration` (Postgres on port 5435).

---

## PR 1: cleanup

### Task 1: Delete `hasActiveAuthorization`

**Files:**
- Modify: `src/escrow/escrow-transaction.service.ts`
- Modify: `src/escrow/escrow-transaction.db.ts`
- Modify: `src/escrow/escrow-transaction.service.spec.ts`

- [ ] **Step 1: Confirm there is no caller**

Run: `grep -rn "hasActiveAuthorization\|findLatestForBid" src web/src shared/src`
Expected: hits only in the three files above.

- [ ] **Step 2: Delete the code**

Remove `hasActiveAuthorization` and the `BidId` import from the service. Remove `findLatestForBid` and the `EscrowTransaction` import from `@prisma/client` in the db (keep the `BidId` import, `HoldRelease` uses it). Remove the whole `describe('hasActiveAuthorization', ...)` block from the service spec and its `BidId` import only if `releaseHold` no longer needs it (it does: keep it).

- [ ] **Step 3: Verify**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 4: Stage and stop**

```bash
git add src/escrow
# after approval: git commit -m "refactor(escrow): delete unused hasActiveAuthorization"
```

---

## PR 2: no double charge

### Task 2: Gateway: `processing` outcome and `findCloseCharges`

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`
- Modify: `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Produces: `IntentStatus`, `IntentOrigin`, `IntentSnapshot`, `findCloseCharges(customerId: StripeCustomerId, bidId: BidId): Promise<IntentSnapshot[]>`, `CardCharge` member `{ outcome: 'processing'; paymentIntentId: StripePaymentIntentId }`.

- [ ] **Step 1: Write the failing tests**

In the spec add `paymentIntentsList: vi.fn(),` to `mocks` and `list: mocks.paymentIntentsList,` to `FakeStripe.paymentIntents`.

In the existing `describe('when the call returns another unfinished status')` change the mocked status and expected reason from `'processing'` to `'requires_confirmation'`. Then add beside it (reuse the surrounding `input`):

```ts
describe('when the call returns processing', () => {
  beforeEach(() => {
    mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'processing' });
  });

  it('reports the charge as processing', async () => {
    await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
      outcome: 'processing',
      paymentIntentId: stripePaymentIntentId('pi_2'),
    });
  });

  it('does not cancel the intent', async () => {
    await adapter.chargeSavedCard(input);

    expect(mocks.paymentIntentsCancel).not.toHaveBeenCalled();
  });
});
```

Add a top-level block (import `bidId` from `../common/ids`):

```ts
describe('findCloseCharges', () => {
  const customer = stripeCustomerId('cus_1');

  function rawCharge(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 'pi_close',
      status: 'succeeded',
      amount: 5_000,
      capture_method: 'automatic',
      latest_charge: { amount_refunded: 0 },
      metadata: { auctionId: 'auction-1', bidId: 'bid-1', bidderId: 'bidder-1', purpose: 'auction_close_charge' },
      ...overrides,
    };
  }

  describe('when the customer has intents for several bids over two pages', () => {
    beforeEach(() => {
      mocks.paymentIntentsList
        .mockResolvedValueOnce({ data: [rawCharge({ id: 'pi_hold', metadata: { attemptId: 'a' } })], has_more: true })
        .mockResolvedValueOnce({ data: [rawCharge()], has_more: false });
    });

    it('returns only the close charges of the bid', async () => {
      const found = await adapter.findCloseCharges(customer, bidId('bid-1'));

      expect(found).toEqual([
        {
          id: 'pi_close',
          status: 'succeeded',
          amountCents: 5_000,
          refundedCents: 0,
          origin: { kind: 'close_charge', auctionId: 'auction-1', bidId: 'bid-1', bidderId: 'bidder-1' },
        },
      ]);
    });

    it('pages by the last intent id', async () => {
      await adapter.findCloseCharges(customer, bidId('bid-1'));

      expect(mocks.paymentIntentsList).toHaveBeenNthCalledWith(2, {
        customer: 'cus_1',
        limit: 100,
        expand: ['data.latest_charge'],
        starting_after: 'pi_hold',
      });
    });
  });

  describe('when stripe fails', () => {
    beforeEach(() => {
      mocks.paymentIntentsList.mockRejectedValue(stripeFailure('StripeConnectionError'));
    });

    it('throws stripe_unavailable', async () => {
      await expect(adapter.findCloseCharges(customer, bidId('bid-1'))).rejects.toBeInstanceOf(StripeUnavailableError);
    });
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts`
Expected: FAIL, `adapter.findCloseCharges is not a function`.

- [ ] **Step 3: Add the port types**

In `stripe-gateway.ts` add to `CardCharge`:

```ts
  | { outcome: 'processing'; paymentIntentId: StripePaymentIntentId }
```

and add:

```ts
export type IntentStatus =
  | 'succeeded'
  | 'processing'
  | 'requires_capture'
  | 'canceled'
  | 'requires_action'
  | 'requires_payment_method'
  | 'other';

export type IntentOrigin =
  | { kind: 'bid_hold'; auctionId: AuctionId; bidderId: BidderId }
  | { kind: 'close_charge'; auctionId: AuctionId; bidId: BidId; bidderId: BidderId }
  | { kind: 'unknown' };

export type IntentSnapshot = {
  id: StripePaymentIntentId;
  status: IntentStatus;
  amountCents: Cents;
  refundedCents: Cents;
  origin: IntentOrigin;
};
```

and on `StripeGateway`:

```ts
  abstract findCloseCharges(customerId: StripeCustomerId, bidId: BidId): Promise<IntentSnapshot[]>;
```

- [ ] **Step 4: Implement in the adapter**

Change the `money` import to `import { cents, type Cents } from '../common/money';` and the `ids` import to `import { auctionId, bidderId, bidId, type AuctionId, type BidId } from '../common/ids';`. Add constants and pure helpers above the class:

```ts
const INTENT_PAGE_SIZE = 100;
const INTENT_STATUSES: ReadonlyMap<string, IntentStatus> = new Map([
  ['succeeded', 'succeeded'],
  ['processing', 'processing'],
  ['requires_capture', 'requires_capture'],
  ['canceled', 'canceled'],
  ['requires_action', 'requires_action'],
  ['requires_payment_method', 'requires_payment_method'],
]);

function intentOrigin(intent: Stripe.PaymentIntent): IntentOrigin {
  const metadata = intent.metadata ?? {};

  try {
    if (metadata.purpose === CLOSE_CHARGE_PURPOSE) {
      return {
        kind: 'close_charge',
        auctionId: auctionId(metadata.auctionId ?? ''),
        bidId: bidId(metadata.bidId ?? ''),
        bidderId: bidderId(metadata.bidderId ?? ''),
      };
    }

    if (metadata.attemptId !== undefined && intent.capture_method === 'manual') {
      return {
        kind: 'bid_hold',
        auctionId: auctionId(metadata.auctionId ?? ''),
        bidderId: bidderId(metadata.bidderId ?? ''),
      };
    }
  } catch {
    return { kind: 'unknown' };
  }

  return { kind: 'unknown' };
}
```

In `chargeSavedCard`, after the `requires_action` branch:

```ts
    if (intent.status === 'processing') {
      this.logger.warn(`Stripe close charge ${paymentIntentId} is still processing`);

      return { outcome: 'processing', paymentIntentId };
    }
```

Add methods:

```ts
  async findCloseCharges(customerId: StripeCustomerId, ofBid: BidId): Promise<IntentSnapshot[]> {
    const found: Stripe.PaymentIntent[] = [];
    let after: string | null = null;

    do {
      const params = {
        customer: customerId,
        limit: INTENT_PAGE_SIZE,
        expand: ['data.latest_charge'],
        ...(after === null ? {} : { starting_after: after }),
      };
      const page: Stripe.ApiList<Stripe.PaymentIntent> = await this.call('findCloseCharges', () =>
        this.client.paymentIntents.list(params),
      );

      found.push(
        ...page.data.filter(
          (intent) => intent.metadata?.purpose === CLOSE_CHARGE_PURPOSE && intent.metadata.bidId === ofBid,
        ),
      );
      after = page.has_more ? (page.data.at(-1)?.id ?? null) : null;
    } while (after !== null);

    return found.map((intent) => this.toIntentSnapshot(intent));
  }

  private toIntentSnapshot(intent: Stripe.PaymentIntent): IntentSnapshot {
    const charge = intent.latest_charge;

    return {
      id: this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId),
      status: INTENT_STATUSES.get(intent.status) ?? 'other',
      amountCents: cents(intent.amount),
      refundedCents: cents(charge == null || typeof charge === 'string' ? 0 : charge.amount_refunded),
      origin: intentOrigin(intent),
    };
  }
```

- [ ] **Step 5: Run the adapter spec**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts`
Expected: PASS. `npm run typecheck` still fails only if the settle usecase mishandles the new union member; Task 3 fixes it.

### Task 3: Settlement looks before it charges

**Files:**
- Create: `src/auctions/usecases/settle-auctions/earlier-charge.ts`
- Create: `src/auctions/usecases/settle-auctions/earlier-charge.spec.ts`
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`, `close-then-settle.int.spec.ts`

**Interfaces:**
- Consumes: `findCloseCharges`, `IntentSnapshot`, `CardCharge` `processing` (Task 2).
- Produces: `pickEarlierCharge(intents: readonly IntentSnapshot[]): IntentSnapshot | null`.

- [ ] **Step 1: Write the failing helper spec**

```ts
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';
import { pickEarlierCharge } from './earlier-charge';

function intent(id: string, status: IntentStatus, refunded = 0): IntentSnapshot {
  return {
    id: stripePaymentIntentId(id),
    status,
    amountCents: cents(5_000),
    refundedCents: cents(refunded),
    origin: { kind: 'unknown' },
  };
}

describe('pickEarlierCharge', () => {
  describe('when there is none', () => {
    it('returns null', () => {
      expect(pickEarlierCharge([])).toBeNull();
    });
  });

  describe('when a succeeded charge sits among failed ones', () => {
    it('picks the succeeded one', () => {
      const picked = pickEarlierCharge([intent('pi_a', 'canceled'), intent('pi_b', 'succeeded')]);

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe('when one succeeded charge was refunded', () => {
    it('picks the unrefunded one', () => {
      const picked = pickEarlierCharge([intent('pi_a', 'succeeded', 5_000), intent('pi_b', 'succeeded')]);

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe('when one charge is processing and another declined', () => {
    it('picks the processing one', () => {
      const picked = pickEarlierCharge([intent('pi_a', 'requires_payment_method'), intent('pi_b', 'processing')]);

      expect(picked?.id).toBe('pi_b');
    });
  });
});
```

- [ ] **Step 2: Implement `earlier-charge.ts`**

```ts
import type { IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';

const RANK: Record<IntentStatus, number> = {
  succeeded: 0,
  processing: 1,
  requires_action: 2,
  requires_capture: 3,
  other: 4,
  requires_payment_method: 5,
  canceled: 6,
};

export function pickEarlierCharge(intents: readonly IntentSnapshot[]): IntentSnapshot | null {
  const ordered = [...intents].sort(
    (left, right) => RANK[left.status] - RANK[right.status] || left.refundedCents - right.refundedCents,
  );

  return ordered[0] ?? null;
}
```

Run: `npx vitest run src/auctions/usecases/settle-auctions/earlier-charge.spec.ts` - PASS.

- [ ] **Step 3: Write the failing usecase tests**

Add `stripe.findCloseCharges.mockResolvedValue([]);` to the top `beforeEach` of the usecase spec and to the `beforeEach` of `close-then-settle.int.spec.ts` that creates `stripe`. Add (import `type IntentSnapshot`, `type IntentStatus`):

```ts
describe('when the bid already has a pinned card', () => {
  const pinnedCard = { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') };

  function earlier(status: IntentStatus, overrides: Partial<IntentSnapshot> = {}): IntentSnapshot {
    return {
      id: chargePi,
      status,
      amountCents: cents(5_000),
      refundedCents: cents(0),
      origin: { kind: 'unknown' },
      ...overrides,
    };
  }

  beforeEach(() => {
    db.loadSettlement.mockResolvedValue(settlement({ hold: null, pinnedCard }));
  });

  describe('when an earlier charge succeeded', () => {
    beforeEach(() => {
      stripe.findCloseCharges.mockResolvedValue([earlier('succeeded')]);
    });

    it('marks the auction paid with that intent', async () => {
      await usecase.execute(now);

      expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
    });

    it('does not charge again', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['was partly refunded', earlier('succeeded', { refundedCents: cents(100) })],
    ['has another amount', earlier('succeeded', { amountCents: cents(4_000) })],
    ['is processing', earlier('processing')],
    ['waits for capture', earlier('requires_capture')],
  ])('when the earlier charge %s', (_label, found) => {
    beforeEach(() => {
      stripe.findCloseCharges.mockResolvedValue([found]);
    });

    it('defers without charging or settling', async () => {
      const totals = await usecase.execute(now);

      expect(totals.deferred).toBe(1);
      expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      expect(db.markPaid).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    });
  });

  describe.each([['requires_payment_method'], ['canceled'], ['requires_action']] as const)(
    'when the earlier charge is %s',
    (status) => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier(status)]);
        stripe.cancelHold.mockResolvedValue(undefined);
      });

      it('fails the payer with that intent', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(
          fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
        );
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    },
  );

  describe('when there is no earlier charge', () => {
    beforeEach(() => {
      stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
    });

    it('charges the pinned card', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_1' }));
    });
  });

  describe('when the lookup fails', () => {
    beforeEach(() => {
      stripe.findCloseCharges.mockRejectedValue(new StripeUnavailableError());
    });

    it('defers without charging', async () => {
      const totals = await usecase.execute(now);

      expect(totals.deferred).toBe(1);
      expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
    });
  });
});

describe('when the bid has no pinned card yet', () => {
  beforeEach(() => {
    db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
    stripe.chargeSavedCard.mockResolvedValue({ outcome: 'processing', paymentIntentId: chargePi });
  });

  it('does not look for an earlier charge', async () => {
    await usecase.execute(now);

    expect(stripe.findCloseCharges).not.toHaveBeenCalled();
  });

  it('defers a processing charge without failing the payer', async () => {
    const totals = await usecase.execute(now);

    expect(totals.deferred).toBe(1);
    expect(fallback.fallBackFrom).not.toHaveBeenCalled();
  });
});
```

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts` - FAIL.

- [ ] **Step 4: Implement in the usecase**

Add `| { outcome: 'pending' }` to `Collection`. Import `pickEarlierCharge`.

In `settle`, before the `failed` check:

```ts
    if (collection.outcome === 'pending') {
      return 'deferred';
    }
```

In `chargeSavedCard`, at the end of the `if (settlement.pinnedCard !== null)` branch, after `card = settlement.pinnedCard;`:

```ts
      const earlier = await this.resolveEarlierCharge(settlement, winner, card);

      if (earlier !== null) {
        return earlier;
      }
```

After `submitCharge`, before the `charged` check:

```ts
    if (charge.outcome === 'processing') {
      this.logger.warn(
        `Auction ${settlement.auctionId} bid ${winner.bidId} close charge ${charge.paymentIntentId} is processing, waiting`,
      );

      return { outcome: 'pending' };
    }
```

Add:

```ts
  private async resolveEarlierCharge(
    settlement: Settlement,
    winner: WinningBid,
    card: SavedCard,
  ): Promise<Collection | null> {
    const earlier = pickEarlierCharge(await this.stripe.findCloseCharges(card.customerId, winner.bidId));

    if (earlier === null) {
      return null;
    }

    const where = `Auction ${settlement.auctionId} bid ${winner.bidId} earlier close charge ${earlier.id}`;

    this.logger.warn(`${where} found with status ${earlier.status}, not charging again`);

    if (earlier.status === 'succeeded' && earlier.amountCents === winner.amountCents && earlier.refundedCents === 0) {
      return { outcome: 'paid', paymentIntentId: earlier.id };
    }

    if (earlier.status === 'requires_action') {
      await this.discardIntent(settlement, winner, earlier.id);

      return { outcome: 'failed', failedPaymentIntentId: earlier.id };
    }

    if (earlier.status === 'requires_payment_method' || earlier.status === 'canceled') {
      return { outcome: 'failed', failedPaymentIntentId: earlier.id };
    }

    if (earlier.status !== 'processing') {
      this.logger.error(`settlement_earlier_charge_unadoptable: ${where} needs staff review`);
    }

    return { outcome: 'pending' };
  }
```

- [ ] **Step 5: Verify**

Run: `npm run verify && npm run test:integration`
Expected: PASS.

- [ ] **Step 6: Confirm the Stripe assumption (manual, test mode)**

Create a PaymentIntent for a test customer, then immediately `stripe payment_intents list --customer <cus>`. Expected: it is listed. Record the result in the PR description. If it is not, stop and revisit spec D2.

- [ ] **Step 7: README, stage and stop**

In the README lifecycle paragraph add: "A retry of a fresh charge first lists the customer's close charges for the bid and reuses the result, so a lost response older than Stripe's idempotency window cannot charge twice. A `processing` charge keeps the auction `PAYMENT_PENDING`."

```bash
git add src/stripe src/auctions/usecases/settle-auctions README.md
# after approval: git commit -m "fix(auctions): reuse an earlier close charge instead of charging again"
```

---

## PR 3: intent reads

### Task 4: Gateway `listIntents` and `retrieveIntent`

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Consumes: `IntentSnapshot`, `toIntentSnapshot`, `INTENT_PAGE_SIZE` (Task 2).
- Produces: `ListIntentsInput`, `IntentPage`, `listIntents(input)`, `retrieveIntent(paymentIntentId)`.

- [ ] **Step 1: Failing tests**

```ts
describe('listIntents', () => {
  const window = {
    createdAfter: new Date('2026-11-01T00:00:00Z'),
    createdBefore: new Date('2026-11-09T00:00:00Z'),
    after: null,
  };
  const raw = {
    id: 'pi_1',
    status: 'requires_capture',
    amount: 5_000,
    capture_method: 'manual',
    latest_charge: null,
    metadata: { auctionId: 'auction-1', bidderId: 'bidder-1', attemptId: 'attempt-1' },
  };

  describe('when more pages exist', () => {
    beforeEach(() => {
      mocks.paymentIntentsList.mockResolvedValue({ data: [raw], has_more: true });
    });

    it('asks for the created window with the charge expanded', async () => {
      await adapter.listIntents(window);

      expect(mocks.paymentIntentsList).toHaveBeenCalledWith({
        created: { gte: 1_793_491_200, lte: 1_794_182_400 },
        limit: 100,
        expand: ['data.latest_charge'],
      });
    });

    it('returns the hold and the next cursor', async () => {
      await expect(adapter.listIntents(window)).resolves.toEqual({
        intents: [
          {
            id: 'pi_1',
            status: 'requires_capture',
            amountCents: 5_000,
            refundedCents: 0,
            origin: { kind: 'bid_hold', auctionId: 'auction-1', bidderId: 'bidder-1' },
          },
        ],
        nextCursor: 'pi_1',
      });
    });
  });

  describe('when it is the last page', () => {
    beforeEach(() => {
      mocks.paymentIntentsList.mockResolvedValue({ data: [{ ...raw, metadata: {} }], has_more: false });
    });

    it('has no next cursor and an unknown origin', async () => {
      const page = await adapter.listIntents(window);

      expect(page.nextCursor).toBeNull();
      expect(page.intents[0].origin).toEqual({ kind: 'unknown' });
    });
  });
});

describe('retrieveIntent', () => {
  beforeEach(() => {
    mocks.paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_1',
      status: 'succeeded',
      amount: 5_000,
      latest_charge: { amount_refunded: 5_000 },
      metadata: {},
    });
  });

  it('expands the charge and reports the refunded amount', async () => {
    const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'));

    expect(mocks.paymentIntentsRetrieve).toHaveBeenCalledWith('pi_1', { expand: ['latest_charge'] });
    expect(intent.refundedCents).toBe(5_000);
  });
});
```

- [ ] **Step 2: Run, see FAIL**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts`

- [ ] **Step 3: Implement**

Port:

```ts
export type ListIntentsInput = { createdAfter: Date; createdBefore: Date; after: StripePaymentIntentId | null };
export type IntentPage = { intents: IntentSnapshot[]; nextCursor: StripePaymentIntentId | null };

  abstract listIntents(input: ListIntentsInput): Promise<IntentPage>;
  abstract retrieveIntent(paymentIntentId: StripePaymentIntentId): Promise<IntentSnapshot>;
```

Adapter:

```ts
function toEpochSeconds(date: Date): number {
  return Math.floor(date.getTime() / MILLIS_PER_SECOND);
}

  async listIntents(input: ListIntentsInput): Promise<IntentPage> {
    const page = await this.call('listIntents', () =>
      this.client.paymentIntents.list({
        created: { gte: toEpochSeconds(input.createdAfter), lte: toEpochSeconds(input.createdBefore) },
        limit: INTENT_PAGE_SIZE,
        expand: ['data.latest_charge'],
        ...(input.after === null ? {} : { starting_after: input.after }),
      }),
    );
    const intents = page.data.map((intent) => this.toIntentSnapshot(intent));

    return { intents, nextCursor: page.has_more ? (intents.at(-1)?.id ?? null) : null };
  }

  async retrieveIntent(paymentIntentId: StripePaymentIntentId): Promise<IntentSnapshot> {
    const intent = await this.call('retrieveIntent', () =>
      this.client.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }),
    );

    return this.toIntentSnapshot(intent);
  }
```

- [ ] **Step 4: Run, see PASS**

### Task 5: Reconcile db

**Files:**
- Create: `src/auctions/usecases/reconcile-payments/reconcile-payments.usecase.db.ts`
- Test: `reconcile-payments.usecase.db.spec.ts`, `reconcile-payments.usecase.db.int.spec.ts` (same folder)

**Interfaces:**
- Produces: `BidFacts`, `IntentLedger`, `findByIntent`, `findBid`, `originExists`.

- [ ] **Step 1: Failing int spec**

```ts
import { auctionId, bidderId, bidId as toBidId } from '../../../common/ids';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('ReconcilePaymentsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ReconcilePaymentsUsecaseDb;
  let ids: { auction: string; bidder: string; bid: string };

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ReconcilePaymentsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    const athlete = await createAthlete(prisma);
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, { raceEntryId: entry.id });
    const bidder = await createBidder(prisma);
    const bid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000, status: 'OUTBID' },
    });
    ids = { auction: auction.id, bidder: bidder.id, bid: bid.id };
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the intent is a hold and the bid was charged on another intent', () => {
    beforeEach(async () => {
      await prisma.escrowTransaction.createMany({
        data: [
          { bidId: ids.bid, stripePaymentIntentId: `pi_hold_${ids.bid}`, type: 'AUTHORIZED', amountCents: 5_000 },
          { bidId: ids.bid, stripePaymentIntentId: `pi_charge_${ids.bid}`, type: 'CAPTURED', amountCents: 5_000 },
        ],
      });
    });

    it('returns the hold rows and the captured intent', async () => {
      await expect(db.findByIntent(stripePaymentIntentId(`pi_hold_${ids.bid}`))).resolves.toMatchObject({
        bidId: ids.bid,
        bidStatus: 'OUTBID',
        auctionOutcome: 'PENDING',
        types: ['AUTHORIZED'],
        amountCents: 5_000,
        capturedIntentId: `pi_charge_${ids.bid}`,
      });
    });
  });

  describe('when no row carries the intent', () => {
    it('returns null', async () => {
      await expect(db.findByIntent(stripePaymentIntentId('pi_unknown'))).resolves.toBeNull();
    });

    it('still finds the bid by id', async () => {
      await expect(db.findBid(toBidId(ids.bid))).resolves.toMatchObject({ capturedIntentId: null });
    });
  });

  describe('when the auction and bidder exist', () => {
    it('recognises the origin', async () => {
      await expect(db.originExists(auctionId(ids.auction), bidderId(ids.bidder))).resolves.toBe(true);
    });
  });

  describe('when the auction is unknown', () => {
    it('does not recognise the origin', async () => {
      await expect(db.originExists(auctionId('missing'), bidderId(ids.bidder))).resolves.toBe(false);
    });
  });
});
```

Add a unit spec with `mockDeep<PrismaService>()` asserting the `where` clauses of `findByIntent` (`{ stripePaymentIntentId: 'pi_1' }`), `findBid` (`{ id: 'bid-1' }`) and the two `count` calls.

Run: `npx vitest run --config vitest.integration.config.ts src/auctions/usecases/reconcile-payments` - FAIL, module not found.

- [ ] **Step 2: Implement**

```ts
import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, BidStatus, EscrowTransactionType, Prisma } from '@prisma/client';
import { bidId as toBidId, type AuctionId, type BidderId, type BidId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type BidFacts = {
  bidId: BidId;
  bidStatus: BidStatus;
  auctionOutcome: AuctionOutcome;
  capturedIntentId: StripePaymentIntentId | null;
};

export type IntentLedger = BidFacts & { types: EscrowTransactionType[]; amountCents: Cents };

const bidSelect = {
  id: true,
  status: true,
  auction: { select: { outcome: true } },
  escrowTransactions: { where: { type: 'CAPTURED' }, select: { stripePaymentIntentId: true }, take: 1 },
} satisfies Prisma.BidSelect;

type BidRow = Prisma.BidGetPayload<{ select: typeof bidSelect }>;

function toBidFacts(bid: BidRow): BidFacts {
  const captured = bid.escrowTransactions[0];

  return {
    bidId: toBidId(bid.id),
    bidStatus: bid.status,
    auctionOutcome: bid.auction.outcome,
    capturedIntentId: captured === undefined ? null : stripePaymentIntentId(captured.stripePaymentIntentId),
  };
}

@Injectable()
export class ReconcilePaymentsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findByIntent(paymentIntentId: StripePaymentIntentId): Promise<IntentLedger | null> {
    const rows = await this.prisma.escrowTransaction.findMany({
      where: { stripePaymentIntentId: paymentIntentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { type: true, amountCents: true, bid: { select: bidSelect } },
    });
    const first = rows[0];

    if (first === undefined) {
      return null;
    }

    return { ...toBidFacts(first.bid), types: rows.map((row) => row.type), amountCents: cents(first.amountCents) };
  }

  async findBid(bidId: BidId): Promise<BidFacts | null> {
    const bid = await this.prisma.bid.findUnique({ where: { id: bidId }, select: bidSelect });

    return bid === null ? null : toBidFacts(bid);
  }

  async originExists(auctionId: AuctionId, bidderId: BidderId): Promise<boolean> {
    const [auctions, bidders] = await Promise.all([
      this.prisma.auction.count({ where: { id: auctionId } }),
      this.prisma.bidder.count({ where: { id: bidderId } }),
    ]);

    return auctions === 1 && bidders === 1;
  }
}
```

- [ ] **Step 3: Verify, stage, stop**

Run: `npm run verify && npm run test:integration` - PASS.

```bash
git add src/stripe src/auctions/usecases/reconcile-payments
# after approval: git commit -m "feat(stripe): add payment intent listing and reconciliation reads"
```

---

## PR 4: decision

### Task 6: Pure decision function

**Files:**
- Create: `src/auctions/usecases/reconcile-payments/decide-reconciliation.ts`
- Test: `decide-reconciliation.spec.ts` (same folder)

**Interfaces:**
- Produces: `decideReconciliation(facts: ReconciliationFacts): ReconciliationAction`.

- [ ] **Step 1: Failing spec**, one `describe` per row of spec section 4.3.

```ts
import { auctionId, bidderId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { IntentOrigin, IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';
import { decideReconciliation, type ReconciliationFacts } from './decide-reconciliation';
import type { IntentLedger } from './reconcile-payments.usecase.db';

const id = stripePaymentIntentId('pi_1');
const other = stripePaymentIntentId('pi_2');
const hold: IntentOrigin = { kind: 'bid_hold', auctionId: auctionId('a'), bidderId: bidderId('b') };
const charge: IntentOrigin = { kind: 'close_charge', auctionId: auctionId('a'), bidId: bidId('bid-1'), bidderId: bidderId('b') };
const release = { bidId: bidId('bid-1'), paymentIntentId: id, amountCents: cents(5_000) };

function intent(status: IntentStatus, origin: IntentOrigin = hold, refunded = 0): IntentSnapshot {
  return { id, status, amountCents: cents(5_000), refundedCents: cents(refunded), origin };
}

function ledger(overrides: Partial<IntentLedger> = {}): IntentLedger {
  return {
    bidId: bidId('bid-1'),
    bidStatus: 'OUTBID',
    auctionOutcome: 'PENDING',
    capturedIntentId: null,
    types: ['AUTHORIZED'],
    amountCents: cents(5_000),
    ...overrides,
  };
}

function facts(overrides: Partial<ReconciliationFacts>): ReconciliationFacts {
  return { intent: intent('requires_capture'), ledger: null, bid: null, originKnown: true, ...overrides };
}

describe('decideReconciliation', () => {
  describe('when a hold has no row and belongs here', () => {
    it('cancels the orphan', () => {
      expect(decideReconciliation(facts({}))).toEqual({ kind: 'cancel_orphan' });
    });
  });

  describe('when a hold has no row and is not ours', () => {
    it('flags it', () => {
      expect(decideReconciliation(facts({ originKnown: false }))).toEqual({ kind: 'flag', code: 'unknown_hold' });
    });
  });

  describe('when an uncaptured intent has no known origin', () => {
    it('does nothing', () => {
      const result = decideReconciliation(facts({ intent: intent('requires_capture', { kind: 'unknown' }) }));

      expect(result).toEqual({ kind: 'none' });
    });
  });

  describe.each([['OUTBID'], ['LOST'], ['PAYMENT_FAILED'], ['WITHDRAWN']] as const)(
    'when the held bid is %s',
    (bidStatus) => {
      it('releases the hold', () => {
        const result = decideReconciliation(facts({ ledger: ledger({ bidStatus }) }));

        expect(result).toEqual({ kind: 'release_hold', release });
      });
    },
  );

  describe('when the held bid was paid on another intent', () => {
    it('releases the hold', () => {
      const result = decideReconciliation(facts({ ledger: ledger({ bidStatus: 'WON', capturedIntentId: other }) }));

      expect(result).toEqual({ kind: 'release_hold', release });
    });
  });

  describe.each([['LEADING'], ['WON']] as const)('when the held bid is %s and unpaid', (bidStatus) => {
    it('keeps the hold', () => {
      expect(decideReconciliation(facts({ ledger: ledger({ bidStatus }) }))).toEqual({ kind: 'none' });
    });
  });

  describe('when the ledger says voided but stripe still holds', () => {
    it('flags the mismatch', () => {
      const result = decideReconciliation(facts({ ledger: ledger({ types: ['AUTHORIZED', 'VOIDED'] }) }));

      expect(result).toEqual({ kind: 'flag', code: 'ledger_mismatch' });
    });
  });

  describe('when stripe canceled an open hold', () => {
    it('records it voided', () => {
      const result = decideReconciliation(facts({ intent: intent('canceled'), ledger: ledger() }));

      expect(result).toEqual({ kind: 'record_voided', release });
    });
  });

  describe('when a charge succeeded', () => {
    const succeeded = intent('succeeded', charge);

    describe('when it was refunded in full', () => {
      it('does nothing', () => {
        const result = decideReconciliation(facts({ intent: intent('succeeded', charge, 5_000) }));

        expect(result).toEqual({ kind: 'none' });
      });
    });

    describe('when it is the captured intent', () => {
      it('does nothing', () => {
        const result = decideReconciliation(facts({ intent: succeeded, bid: ledger({ capturedIntentId: id }) }));

        expect(result).toEqual({ kind: 'none' });
      });
    });

    describe('when another intent was captured for the bid', () => {
      it('flags a duplicate', () => {
        const result = decideReconciliation(facts({ intent: succeeded, bid: ledger({ capturedIntentId: other }) }));

        expect(result).toEqual({ kind: 'flag', code: 'duplicate_charge' });
      });
    });

    describe.each([['PAYMENT_PENDING'], ['PAYMENT_ACTION_REQUIRED']] as const)(
      'when the winner is still collecting (%s)',
      (auctionOutcome) => {
        it('does nothing', () => {
          const bid = ledger({ bidStatus: 'WON', auctionOutcome });

          expect(decideReconciliation(facts({ intent: succeeded, bid }))).toEqual({ kind: 'none' });
        });
      },
    );

    describe('when the bid failed to pay', () => {
      it('flags a stray charge', () => {
        const bid = ledger({ bidStatus: 'PAYMENT_FAILED', auctionOutcome: 'PAYMENT_FAILED' });

        expect(decideReconciliation(facts({ intent: succeeded, bid }))).toEqual({ kind: 'flag', code: 'stray_charge' });
      });
    });

    describe('when the bid cannot be found', () => {
      it('flags an unknown charge', () => {
        const result = decideReconciliation(facts({ intent: succeeded }));

        expect(result).toEqual({ kind: 'flag', code: 'unknown_charge' });
      });
    });

    describe('when an orphan hold was captured', () => {
      it('flags a stray charge', () => {
        const result = decideReconciliation(facts({ intent: intent('succeeded') }));

        expect(result).toEqual({ kind: 'flag', code: 'stray_charge' });
      });
    });
  });

  describe('when a charge is processing for a failed payer', () => {
    it('flags it', () => {
      const bid = ledger({ bidStatus: 'PAYMENT_FAILED', auctionOutcome: 'PAYMENT_FAILED' });

      expect(decideReconciliation(facts({ intent: intent('processing', charge), bid }))).toEqual({
        kind: 'flag',
        code: 'processing_stray',
      });
    });
  });
});
```

- [ ] **Step 2: Implement**

```ts
import type { HoldRelease } from '../../../escrow/escrow-transaction.db';
import type { IntentSnapshot } from '../../../stripe/stripe-gateway';
import type { BidFacts, IntentLedger } from './reconcile-payments.usecase.db';

export type FlagCode =
  | 'stray_charge'
  | 'duplicate_charge'
  | 'processing_stray'
  | 'unknown_hold'
  | 'unknown_charge'
  | 'ledger_mismatch';

export type ReconciliationAction =
  | { kind: 'none' }
  | { kind: 'cancel_orphan' }
  | { kind: 'release_hold'; release: HoldRelease }
  | { kind: 'record_voided'; release: HoldRelease }
  | { kind: 'flag'; code: FlagCode };

export type ReconciliationFacts = {
  intent: IntentSnapshot;
  ledger: IntentLedger | null;
  bid: BidFacts | null;
  originKnown: boolean;
};

const NONE: ReconciliationAction = { kind: 'none' };
const SUPERSEDED: ReadonlySet<string> = new Set(['OUTBID', 'LOST', 'PAYMENT_FAILED', 'WITHDRAWN']);
const COLLECTING: ReadonlySet<string> = new Set(['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED']);

function flag(code: FlagCode): ReconciliationAction {
  return { kind: 'flag', code };
}

function isOpenHold(ledger: IntentLedger): boolean {
  return ledger.types.includes('AUTHORIZED') && !ledger.types.includes('VOIDED') && !ledger.types.includes('CAPTURED');
}

function releaseOf(intent: IntentSnapshot, ledger: IntentLedger): HoldRelease {
  return { bidId: ledger.bidId, paymentIntentId: intent.id, amountCents: ledger.amountCents };
}

function onUncaptured({ intent, ledger, originKnown }: ReconciliationFacts): ReconciliationAction {
  if (ledger === null) {
    if (intent.origin.kind !== 'bid_hold') {
      return NONE;
    }

    return originKnown ? { kind: 'cancel_orphan' } : flag('unknown_hold');
  }

  if (!isOpenHold(ledger)) {
    return flag('ledger_mismatch');
  }

  const paidElsewhere = ledger.capturedIntentId !== null && ledger.capturedIntentId !== intent.id;

  if (SUPERSEDED.has(ledger.bidStatus) || paidElsewhere) {
    return { kind: 'release_hold', release: releaseOf(intent, ledger) };
  }

  return NONE;
}

function onCanceled({ intent, ledger }: ReconciliationFacts): ReconciliationAction {
  if (ledger === null || !isOpenHold(ledger)) {
    return NONE;
  }

  return { kind: 'record_voided', release: releaseOf(intent, ledger) };
}

function onUnknownBid({ intent, originKnown }: ReconciliationFacts): ReconciliationAction {
  if (intent.origin.kind === 'close_charge') {
    return flag('unknown_charge');
  }

  if (intent.origin.kind === 'bid_hold' && originKnown) {
    return flag(intent.status === 'processing' ? 'processing_stray' : 'stray_charge');
  }

  return NONE;
}

function onMoneyMoving(facts: ReconciliationFacts): ReconciliationAction {
  const { intent } = facts;
  const bid = facts.ledger ?? facts.bid;

  if (intent.status === 'succeeded' && intent.refundedCents >= intent.amountCents) {
    return NONE;
  }

  if (bid === null) {
    return onUnknownBid(facts);
  }

  if (bid.capturedIntentId === intent.id) {
    return NONE;
  }

  if (intent.status === 'succeeded' && bid.capturedIntentId !== null) {
    return flag('duplicate_charge');
  }

  if (bid.bidStatus === 'WON' && COLLECTING.has(bid.auctionOutcome)) {
    return NONE;
  }

  return flag(intent.status === 'processing' ? 'processing_stray' : 'stray_charge');
}

export function decideReconciliation(facts: ReconciliationFacts): ReconciliationAction {
  const { status } = facts.intent;

  if (status === 'requires_capture') {
    return onUncaptured(facts);
  }

  if (status === 'canceled') {
    return onCanceled(facts);
  }

  if (status === 'succeeded' || status === 'processing') {
    return onMoneyMoving(facts);
  }

  return NONE;
}
```

- [ ] **Step 3: Run, PASS**

Run: `npx vitest run src/auctions/usecases/reconcile-payments/decide-reconciliation.spec.ts`

### Task 7: Reconciler (facts, decision, effect)

**Files:**
- Create: `src/auctions/usecases/reconcile-payments/reconcile-intent.ts`
- Modify: `src/escrow/escrow-transaction.service.ts`
- Test: `reconcile-intent.spec.ts`, `src/escrow/escrow-transaction.service.spec.ts`

**Interfaces:**
- Consumes: Tasks 5 and 6, `EscrowTransactionService.releaseHold`, `StripeGateway.cancelHold`.
- Produces: `IntentReconciler.reconcile(intent: IntentSnapshot): Promise<ReconciliationResult>` where `ReconciliationResult = 'none' | 'canceled' | 'released' | 'voided' | 'flagged'`; `EscrowTransactionService.recordLapsedHold(release: HoldRelease): Promise<void>`.

- [ ] **Step 1: Failing specs**

Escrow service:

```ts
describe('recordLapsedHold', () => {
  const release = { bidId: 'bid-1' as BidId, paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(5_000) };

  it('records VOIDED without calling stripe', async () => {
    await service.recordLapsedHold(release);

    expect(db.recordVoided).toHaveBeenCalledWith(release);
    expect(stripe.cancelHold).not.toHaveBeenCalled();
  });
});
```

Reconciler (mock `ReconcilePaymentsUsecaseDb`, `StripeGateway`, `EscrowTransactionService` with `mockDeep`, build with `new IntentReconciler(db, stripe, escrow)`, spy `Logger.prototype.warn` / `error`):

- `when a hold has no row` / `it` looks up the origin and cancels the intent: expect `db.originExists` with the metadata ids, `stripe.cancelHold('pi_1')`, result `'canceled'`.
- `when the hold is superseded` / `it` releases through escrow: expect `escrow.releaseHold(release)`, result `'released'`, `originExists` not called.
- `when the hold already lapsed` / `it` records it voided: expect `escrow.recordLapsedHold(release)`, result `'voided'`.
- `when a stray charge is found` / `it` logs `payment_reconciliation_stray_charge` at error, calls neither stripe nor escrow, result `'flagged'`.
- `when the charge is unknown` / `it` logs at warn.
- `when a close charge has no row` / `it` loads the bid from the metadata bid id (`db.findBid('bid-1')`).
- `when the status needs no decision` (`requires_action`) / `it` makes no db call, result `'none'`.

- [ ] **Step 2: Implement**

`escrow-transaction.service.ts`:

```ts
  async recordLapsedHold(release: HoldRelease): Promise<void> {
    await this.db.recordVoided(release);
  }
```

`reconcile-intent.ts`:

```ts
import { Injectable, Logger } from '@nestjs/common';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import {
  decideReconciliation,
  type FlagCode,
  type ReconciliationAction,
  type ReconciliationFacts,
} from './decide-reconciliation';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

export type ReconciliationResult = 'none' | 'canceled' | 'released' | 'voided' | 'flagged';

const DECIDABLE: ReadonlySet<string> = new Set(['requires_capture', 'canceled', 'succeeded', 'processing']);
const FOREIGN_FLAGS: ReadonlySet<FlagCode> = new Set(['unknown_hold', 'unknown_charge']);

@Injectable()
export class IntentReconciler {
  private readonly logger = new Logger(IntentReconciler.name);

  constructor(
    private readonly db: ReconcilePaymentsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly escrow: EscrowTransactionService,
  ) {}

  async reconcile(intent: IntentSnapshot): Promise<ReconciliationResult> {
    if (!DECIDABLE.has(intent.status)) {
      return 'none';
    }

    const action = decideReconciliation(await this.gather(intent));

    return this.apply(intent, action);
  }

  private async gather(intent: IntentSnapshot): Promise<ReconciliationFacts> {
    const { origin } = intent;
    const ledger = await this.db.findByIntent(intent.id);

    if (ledger !== null) {
      return { intent, ledger, bid: null, originKnown: true };
    }

    const bid = origin.kind === 'close_charge' ? await this.db.findBid(origin.bidId) : null;
    const originKnown =
      origin.kind === 'bid_hold' ? await this.db.originExists(origin.auctionId, origin.bidderId) : false;

    return { intent, ledger, bid, originKnown };
  }

  private async apply(intent: IntentSnapshot, action: ReconciliationAction): Promise<ReconciliationResult> {
    if (action.kind === 'cancel_orphan') {
      await this.stripe.cancelHold(intent.id);
      this.logger.warn(`Canceled orphan hold ${intent.id} (${this.describeOrigin(intent)})`);

      return 'canceled';
    }

    if (action.kind === 'release_hold') {
      await this.escrow.releaseHold(action.release);
      this.logger.warn(`Released leftover hold ${intent.id} of bid ${action.release.bidId}`);

      return 'released';
    }

    if (action.kind === 'record_voided') {
      await this.escrow.recordLapsedHold(action.release);
      this.logger.log(`Recorded lapsed hold ${intent.id} of bid ${action.release.bidId} as voided`);

      return 'voided';
    }

    if (action.kind === 'flag') {
      this.report(intent, action.code);

      return 'flagged';
    }

    return 'none';
  }

  private report(intent: IntentSnapshot, code: FlagCode): void {
    const message = `payment_reconciliation_${code}: intent ${intent.id} status ${intent.status} amount ${intent.amountCents} (${this.describeOrigin(intent)})`;

    if (FOREIGN_FLAGS.has(code)) {
      this.logger.warn(message);

      return;
    }

    this.logger.error(message);
  }

  private describeOrigin(intent: IntentSnapshot): string {
    const { origin } = intent;

    if (origin.kind === 'unknown') {
      return 'origin unknown';
    }

    const bid = origin.kind === 'close_charge' ? ` bid ${origin.bidId}` : '';

    return `${origin.kind} auction ${origin.auctionId} bidder ${origin.bidderId}${bid}`;
  }
}
```

- [ ] **Step 3: Verify, stage, stop**

Run: `npm run verify` - PASS.

```bash
git add src/auctions/usecases/reconcile-payments src/escrow
# after approval: git commit -m "feat(auctions): decide and apply payment intent reconciliation"
```

---

## PR 5: sweep

### Task 8: Sweep usecase, task and wiring

**Files:**
- Create: `reconcile-payments.usecase.ts`, `reconcile-payments.module.ts` and `reconcile-payments.usecase.spec.ts` in `src/auctions/usecases/reconcile-payments/`
- Create: `src/auctions/payment-reconciliation.task.ts`, `payment-reconciliation.task.spec.ts`
- Modify: `src/auctions/auction.service.ts` (+ spec), `src/auctions/auctions.module.ts`, `src/config/env.validation.ts` (+ its spec), `.env.example`, `README.md`

**Interfaces:**
- Consumes: `listIntents`, `retrieveIntent`, `IntentReconciler`.
- Produces: `ReconcilePaymentsUsecase.execute(now: Date): Promise<ReconcileTotals>`, `.executeFor(id: StripePaymentIntentId): Promise<ReconciliationResult>`, `AuctionService.reconcilePayments(now)`, `AuctionService.reconcilePaymentIntent(id)`.

- [ ] **Step 1: Failing usecase spec** (mock `StripeGateway` and `IntentReconciler`)

```ts
const now = new Date('2026-11-09T06:00:00Z');

describe('execute', () => {
  it('scans from eight days ago up to fifteen minutes ago', async () => {
    stripe.listIntents.mockResolvedValue({ intents: [], nextCursor: null });

    await usecase.execute(now);

    expect(stripe.listIntents).toHaveBeenCalledWith({
      createdAfter: new Date('2026-11-01T06:00:00Z'),
      createdBefore: new Date('2026-11-09T05:45:00Z'),
      after: null,
    });
  });

  describe('when there are two pages and one intent fails', () => {
    beforeEach(() => {
      stripe.listIntents
        .mockResolvedValueOnce({ intents: [first, second], nextCursor: second.id })
        .mockResolvedValueOnce({ intents: [third], nextCursor: null });
      reconciler.reconcile
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce('released')
        .mockResolvedValueOnce('flagged');
    });

    it('processes the rest and counts everything', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        scanned: 3,
        canceled: 0,
        released: 1,
        voided: 0,
        flagged: 1,
        failed: 1,
      });
    });

    it('follows the cursor', async () => {
      await usecase.execute(now);

      expect(stripe.listIntents).toHaveBeenNthCalledWith(2, expect.objectContaining({ after: second.id }));
    });
  });
});

describe('executeFor', () => {
  it('reconciles the live intent', async () => {
    stripe.retrieveIntent.mockResolvedValue(first);
    reconciler.reconcile.mockResolvedValue('voided');

    await expect(usecase.executeFor(first.id)).resolves.toBe('voided');
    expect(reconciler.reconcile).toHaveBeenCalledWith(first);
  });
});
```

with `first` / `second` / `third` built as `{ id: stripePaymentIntentId('pi_1'), status: 'succeeded', amountCents: cents(5_000), refundedCents: cents(0), origin: { kind: 'unknown' } }` (ids `pi_1`, `pi_2`, `pi_3`).

- [ ] **Step 2: Implement usecase and module**

```ts
import { Injectable, Logger } from '@nestjs/common';
import type { StripePaymentIntentId } from '../../../common/stripe-ids';
import { StripeGateway, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import { IntentReconciler, type ReconciliationResult } from './reconcile-intent';

export const RECONCILIATION_LOOKBACK_MILLIS = 691_200_000;
export const RECONCILIATION_MIN_AGE_MILLIS = 900_000;

export type ReconcileTotals = {
  scanned: number;
  canceled: number;
  released: number;
  voided: number;
  flagged: number;
  failed: number;
};

@Injectable()
export class ReconcilePaymentsUsecase {
  private readonly logger = new Logger(ReconcilePaymentsUsecase.name);

  constructor(
    private readonly stripe: StripeGateway,
    private readonly reconciler: IntentReconciler,
  ) {}

  async execute(now: Date): Promise<ReconcileTotals> {
    const totals: ReconcileTotals = { scanned: 0, canceled: 0, released: 0, voided: 0, flagged: 0, failed: 0 };
    const createdAfter = new Date(now.getTime() - RECONCILIATION_LOOKBACK_MILLIS);
    const createdBefore = new Date(now.getTime() - RECONCILIATION_MIN_AGE_MILLIS);
    let after: StripePaymentIntentId | null = null;

    do {
      const page = await this.stripe.listIntents({ createdAfter, createdBefore, after });

      for (const intent of page.intents) {
        await this.reconcileOne(intent, totals);
      }

      after = page.nextCursor;
    } while (after !== null);

    return totals;
  }

  async executeFor(paymentIntentId: StripePaymentIntentId): Promise<ReconciliationResult> {
    return this.reconciler.reconcile(await this.stripe.retrieveIntent(paymentIntentId));
  }

  private async reconcileOne(intent: IntentSnapshot, totals: ReconcileTotals): Promise<void> {
    totals.scanned += 1;

    try {
      const result = await this.reconciler.reconcile(intent);

      if (result !== 'none') {
        totals[result] += 1;
      }
    } catch (error) {
      totals.failed += 1;
      this.logger.error(
        `Reconciliation of intent ${intent.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
```

```ts
@Module({
  imports: [StripeModule, EscrowModule],
  providers: [ReconcilePaymentsUsecase, ReconcilePaymentsUsecaseDb, IntentReconciler],
  exports: [ReconcilePaymentsUsecase],
})
export class ReconcilePaymentsModule {}
```

- [ ] **Step 3: Service delegate (test first)**

Add the `ReconcilePaymentsUsecase` mock to the `auction.service.spec.ts` providers and assert both delegates pass their argument through. Then:

```ts
  reconcilePayments(now: Date): Promise<ReconcileTotals> {
    return this.reconcilePaymentsUsecase.execute(now);
  }

  reconcilePaymentIntent(paymentIntentId: StripePaymentIntentId): Promise<ReconciliationResult> {
    return this.reconcilePaymentsUsecase.executeFor(paymentIntentId);
  }
```

with `private readonly reconcilePaymentsUsecase: ReconcilePaymentsUsecase` in the constructor and `ReconcilePaymentsModule` in `AuctionsModule.imports`.

- [ ] **Step 4: Env flag (test first)**

In the env validation spec assert default `true`, `'false'` gives `false`, `'yes'` is rejected. Extract the existing boolean transform into a module function and use it for both flags:

```ts
function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return value;
}

  @Transform(toBoolean)
  @IsBoolean()
  PAYMENT_RECONCILIATION_ENABLED: boolean = true;
```

- [ ] **Step 5: Task (test first)**

Spec (nested): `when disabled` it does not call the service; `when a run is in progress` the second call returns without calling; `when something changed` it logs the totals; `when the service throws` it logs `error` and allows the next run.

```ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { EnvironmentVariables } from '../config/env.validation';
import { AuctionService } from './auction.service';

const HOURLY_AT_MINUTE_17 = '17 * * * *';

@Injectable()
export class PaymentReconciliationTask {
  private readonly logger = new Logger(PaymentReconciliationTask.name);
  private running = false;

  constructor(
    private readonly auctions: AuctionService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  @Cron(HOURLY_AT_MINUTE_17)
  async run(): Promise<void> {
    if (!this.config.get('PAYMENT_RECONCILIATION_ENABLED', { infer: true }) || this.running) {
      return;
    }

    this.running = true;

    try {
      const totals = await this.auctions.reconcilePayments(new Date());

      this.logger.log(
        `Payment reconciliation: scanned=${totals.scanned} canceled=${totals.canceled} released=${totals.released} voided=${totals.voided} flagged=${totals.flagged} failed=${totals.failed}`,
      );
    } catch (error) {
      this.logger.error(`Payment reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
```

The summary is logged on every run (HYR-25 needs a heartbeat); change the spec's third case to `when a run completes`. Register the task in `AuctionsModule.providers`.

- [ ] **Step 6: Docs**

`.env.example`: `PAYMENT_RECONCILIATION_ENABLED=true`. README: add a "Payment reconciliation" paragraph covering cadence, the 8-day / 15-minute window, the automatic actions from spec D1, the log codes from D8, and the flag; replace "Until the reconciliation sweep ticket lands, Stripe drops such holds at `capture_before` (about 7 days)." with "The hourly reconciliation sweep cancels them."

- [ ] **Step 7: Verify, manual check, stage, stop**

Run: `npm run verify && npm run test:integration` - PASS. Test mode: create a manual-capture intent with `auctionId`, `bidderId`, `attemptId` of local rows and no escrow row, wait 15 minutes, trigger a run, expect it canceled.

```bash
git add src/auctions src/config .env.example README.md
# after approval: git commit -m "feat(auctions): add hourly payment reconciliation sweep"
```

---

## PR 6: webhooks

### Task 9: `payment_intent.*` handler

**Files:**
- Create: `src/auctions/payment-intent.handler.ts`, `payment-intent.handler.spec.ts`
- Modify: `src/auctions/auctions.module.ts`, `docs/runbooks/stripe-connect-setup.md`, `README.md`

**Interfaces:**
- Consumes: `AuctionService.reconcilePaymentIntent`, `StripeEventHandlerRegistry`.

- [ ] **Step 1: Failing spec**

```ts
function event(type: string, data: Record<string, unknown> = { id: 'pi_1' }): StripeEvent {
  return { id: 'evt_1', type, created: new Date(), accountId: null, data };
}
```

Cases (service mocked with `mockDeep<AuctionService>()`, registry `new StripeEventHandlerRegistry()`):

- `it` registers itself on module init.
- `handles` true for `payment_intent.succeeded`, `.canceled`, `.payment_failed`; false for `payment_intent.created` and `setup_intent.succeeded`.
- `when the intent succeeded` and `when it was canceled`: calls `reconcilePaymentIntent('pi_1')`.
- `when the payment failed`: warns, does not call the service.
- `when the event is from a connected account`: ignored.
- `when the id is missing or malformed`: logs, resolves, no call.
- `when reconciliation throws`: the rejection propagates (so the webhook service releases the claim and Stripe retries).

- [ ] **Step 2: Implement**

```ts
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../common/stripe-ids';
import type { StripeEvent } from '../stripe/stripe-gateway';
import { StripeEventHandler } from '../stripe/webhooks/stripe-event-handler';
import { StripeEventHandlerRegistry } from '../stripe/webhooks/stripe-event-handler-registry';
import { AuctionService } from './auction.service';

const PAYMENT_FAILED_EVENT = 'payment_intent.payment_failed';
const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  'payment_intent.succeeded',
  'payment_intent.canceled',
  PAYMENT_FAILED_EVENT,
]);

@Injectable()
export class PaymentIntentHandler extends StripeEventHandler implements OnModuleInit {
  private readonly logger = new Logger(PaymentIntentHandler.name);

  constructor(
    private readonly auctions: AuctionService,
    private readonly registry: StripeEventHandlerRegistry,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  handles(type: string): boolean {
    return HANDLED_EVENTS.has(type);
  }

  async handle(event: StripeEvent): Promise<void> {
    if (event.accountId != null) {
      this.logger.debug(`Webhook ${event.id} (${event.type}) is for a connected account, ignored`);

      return;
    }

    const paymentIntentId = this.parseId(event);

    if (paymentIntentId === null) {
      return;
    }

    if (event.type === PAYMENT_FAILED_EVENT) {
      this.logger.warn(`Webhook ${event.id}: payment failed on intent ${paymentIntentId}`);

      return;
    }

    await this.auctions.reconcilePaymentIntent(paymentIntentId);
  }

  private parseId(event: StripeEvent): StripePaymentIntentId | null {
    const { id } = event.data;

    try {
      return stripePaymentIntentId(typeof id === 'string' ? id : '');
    } catch {
      this.logger.error(`Webhook ${event.id} (${event.type}): malformed payment intent id, ignored`);

      return null;
    }
  }
}
```

Add `StripeModule` to `AuctionsModule.imports` and `PaymentIntentHandler` to its providers.

- [ ] **Step 3: Docs**

Runbook section 4 table, platform row: `setup_intent.succeeded`, `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`; add "Subscribe the `payment_intent.*` events only after the HYR-71 webhook code is deployed, test and live." Add the same line to the checklist in section 9. README "Stripe events handled" table: one row per event with the effects from spec D6.

- [ ] **Step 4: Verify, manual check, stage, stop**

Run: `npm run verify && npm run test:integration` - PASS. Test mode with `stripe listen --forward-to localhost:3000/stripe/webhooks/platform`: cancel a leading bid's hold in the dashboard, expect a `VOIDED` row.

```bash
git add src/auctions docs/runbooks README.md
# after approval: git commit -m "feat(stripe): handle payment_intent webhooks for reconciliation"
```

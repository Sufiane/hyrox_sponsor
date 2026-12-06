# HYR-15 Proof expiry, auto-refund, reminders, grace and strike policy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every `AWAITING_PROOF` auction past its (possibly grace-extended) deadline with no accepted proof is returned to the bidder with the platform's processing fee retained (`FORFEITED_FEE`), the athlete gets one reminder 12h before the deadline, a late rejection extends the deadline by 24h, and a missed deadline records one strike.

**Architecture:** New `ExpireProofsUsecase` as a fifth concurrent guarded branch in `AuctionService.runLifecycleTick` (disjoint `AWAITING_PROOF`), using a claim lease + deterministic Stripe idempotency key + CAS commit, mirroring settle/payout. New `StripeGateway.refundPaymentIntent` (partial refund) is the only Stripe change. Grace is a deadline extension inside `ReviewProofUsecaseDb.reject`'s transaction. Three new `NotificationKind` values, failure-isolated post-commit sends.

**Tech Stack:** NestJS 12 ESM, Vitest, Prisma 6.19.3 (Postgres port 5435), `stripe@23.1.0` (`2026-10-28.endive`), SvelteKit web.

**Spec:** `docs/specs/2026-12-06-hyr-15-proof-expiry-refund-design.md` (decisions E1-E17, D1-D6; no open questions — D2 fee wording needs product/legal confirm, see spec section 9).

## Ticket split (read first)

Total about 2,060 lines including tests, over the 800 cap. Five stacked PRs after the docs PR; S2 and S3 are parallel with S1 (no shared files).

| Slice | Branch | Layer / actor | Depends on | Est. lines | Tasks |
|---|---|---|---|---|---|
| S0 docs | `hyr-15` | docs | none | spec + plan | none |
| S1 schema + fee + expiry db | `hyr-15-a` | schema, auctions db | S0 | 550 | 1-3 |
| S2 stripe refund | `hyr-15-b` | backend, stripe | S0 | 380 | 4-5 |
| S3 grace + dead-code removal | `hyr-15-c` | backend, proofs | S0 | 180 | 6 |
| S4 expiry usecase + wiring | `hyr-15-d` | backend, auctions | S1, S2, S3 | 700 | 7-9 |
| S5 athlete web | `hyr-15-e` | web, athlete | S1 | 250 | 10-11 |

Parallelism: S1, S2, S3 start together after S0; S4 needs all three; S5 needs only S1's contract (backend S1-S4 and web S5 are independent once the `listOwnAwaiting` gain is fixed — web can start against the section 4 contract with a stubbed API as soon as S1 merges). S1-S3 merged alone change no runtime behavior (columns absent from queries, no caller of the refund method, grace only fires on staff reject after this ships). S4 switches expiry/reminders on.

Branch names follow the zero-padded rule (`hyr-15`); conventional commits; commits end with the Co-Authored-By line from the session reminder. Stage and stop before committing implementation work (user runs `/crit`). Move Linear HYR-15 to In Progress when starting, In Review when staged. Zero-padded branch `hyr-15` (not Conductor's auto-name).

Moved out (spec section 9): disputes on `FORFEITED_FEE` (HYR-19), HYR-25 alerts (this spec names the signals), staff-review SLA for `PENDING` (new ticket), bidder web view, HTML email templates.

## Global Constraints

- Hexagonal split: `*.service.ts` / `*.usecase.ts` never import `@prisma/client` or `src/prisma/` (dependency-cruiser enforces: `npm run lint:arch`); `*.db.ts` / `*.usecase.db.ts` are the only ORM files; no domain throws in db files. Only `src/stripe/stripe.adapter.ts` imports `stripe`.
- Call direction controller -> service -> usecase -> usecase db. Usecases never call back into the service. `ExpireProofsUsecase` may depend on `StripeGateway` and `Notifier` (via its notifier), never on `AuctionService`.
- Explicit return types on every function; no single-letter names (except `i/j/k` in indexed loops); braces on every `if`; blank line before `if/for/while/return/throw` unless first in block; no nested function declarations; no `!!`; constructor injected deps `private readonly`; numeric separators on literals of 5+ digits; no barrel files; no comments unless a non-obvious why.
- Branded types for ids/money; cast to a brand only in `*.db.ts` and the adapter, never in services. Use validating constructors (`cents`, `stripePaymentIntentId`, `normalizeEmail`, `auctionId`, `athleteId`).
- Errors: `DomainError` subclasses with snake_case codes; human message to `Logger` (`warn` for not-found, `error` for deferred expiry) at the throw site. Never log emails or Stripe ids in detail logs beyond ids already logged by settle/payout.
- Money is cents end to end. Currency `usd`. No dollar conversion.
- DB naming: snake_case via `@map`/`@@map`; native ESM, `.js` extensions on relative imports in the existing files' style (match neighbours).
- Dependencies pinned to exact versions (no `^`/`~`); no new dependencies in this ticket.
- Jest/Vitest structure: nested `describe` per condition (`when ...`), short `it` titles stating the outcome, shared setup in that describe's `beforeEach`.
- No env vars, no new scheduler interval (existing `AUCTION_SCHEDULER_ENABLED` covers the new branch).
- Spec/plan paths: `docs/specs/`, `docs/plans/` (not `docs/superpowers/`).
- Verification gate before staging each slice: `npm run verify:fast` plus, for slices touching Prisma queries, `npm run test:integration`.

## File Structure

Backend
- `prisma/schema.prisma` (modify: 3 `Auction` columns), `prisma/migrations/<ts>_proof_expiry/migration.sql` (create)
- `src/auctions/processing-fee.ts` (create: `computeProcessingFee`), `src/auctions/auction-window.ts` (modify: `PROOF_REJECTION_GRACE_HOURS`)
- `src/auctions/usecases/expire-proofs/{expire-proofs.usecase.ts, expire-proofs.usecase.db.ts, expire-messages.ts, expire-notifier.ts, expire-proofs.module.ts}` (create)
- `src/stripe/stripe-gateway.ts` (modify: `refundPaymentIntent`), `src/stripe/stripe.adapter.ts` (modify)
- `src/notifications/notifier.ts` (modify: 3 kinds)
- `src/proofs/usecases/review-proof/review-proof.usecase.db.ts` (modify: grace extension), `src/proofs/sponsorship-proof.db.ts` + `sponsorship-proof.service.ts` (modify: delete dead `findExpirable` / widen `listOwnAwaiting`)
- `src/auctions/auction.service.ts`, `auction-scheduler.task.ts`, `auctions.module.ts` (modify)

Web
- `web/src/lib/proofs/proof-types.ts`, `ProofList.svelte` (+ `.spec.ts`) (modify)

---

# Slice S1: schema and contract (branch `hyr-15-a`)

### Task 1: Processing-fee helper

**Files:**
- Create: `src/auctions/processing-fee.ts`
- Test: `src/auctions/processing-fee.spec.ts`

**Interfaces:**
- Produces (integer math only, no floats):

```ts
export type ProcessingFee = { amountCents: Cents; refundCents: Cents };

export function computeProcessingFee(grossAmountCents: Cents): ProcessingFee;
```

Implementation: `feeCents = Math.min(gross, Math.round(gross * 29 / 1000) + 30)`; `refundCents = gross - feeCents`; both through `cents()` (floats avoided: `29/1000` divisor, one `Math.round`).

- [ ] **Step 1: Write failing specs**

```ts
describe('when the gross amount is a normal bid', () => {
  it('takes 2.9% plus 30 cents', () => {
    expect(computeProcessingFee(cents(1_000))).toEqual({ amountCents: cents(59), refundCents: cents(941) });
  });
});

describe('when the gross amount is smaller than the fee', () => {
  it('caps the fee at the gross amount', () => {
    expect(computeProcessingFee(cents(20))).toEqual({ amountCents: cents(20), refundCents: cents(0) });
  });
});
```

- [ ] **Step 2:** `npx vitest run src/auctions/processing-fee.spec.ts` -> FAIL (module missing).
- [ ] **Step 3: Implement** mirroring `src/auctions/commission.ts` style (`const PROCESSING_FEE_BPS = 290` or the 29/1000 form; keep the constant named, no float percent).
- [ ] **Step 4:** run specs -> PASS; `npm run verify:fast`. **Step 5: Stage.** Message: `feat(auctions): add processing fee computation`.

### Task 2: Schema migration

**Files:**
- Modify: `prisma/schema.prisma` (`Auction`)
- Create: `prisma/migrations/<ts>_proof_expiry/migration.sql`
- Test: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.db.int.spec.ts` (created in Task 3; this task only proves the columns exist)

**Interfaces:**
- Produces: `Auction.expiryClaimedAt DateTime? @map("expiry_claimed_at")`, `expiryAttempts Int @default(0) @map("expiry_attempts")`, `proofReminderSentAt DateTime? @map("proof_reminder_sent_at")`. No new enums (all values exist).

- [ ] **Step 1:** Edit the schema (add three fields next to `payoutAttempts`).
- [ ] **Step 2: Hand-write the migration** (additive only):

```sql
ALTER TABLE "auctions"
  ADD COLUMN "expiry_claimed_at" TIMESTAMPTZ(3),
  ADD COLUMN "expiry_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "proof_reminder_sent_at" TIMESTAMPTZ(3);
ALTER TABLE "auctions" ALTER COLUMN "expiry_attempts" DROP DEFAULT;
```
- [ ] **Step 3:** `npx prisma migrate dev` (local DB port 5435), `npx prisma generate`. **Step 4:** shadow-DB `prisma migrate diff` sanity check from README (no DROP of existing constraints). **Step 5: Stage.**

### Task 3: Expiry usecase db

**Files:**
- Create: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.db.ts`, `.usecase.db.spec.ts`, `.usecase.db.int.spec.ts`

**Interfaces:**
- Produces:

```ts
export type ExpireAthlete = { athleteId: AthleteId; name: string; email: NormalizedEmail };
export type ExpireBidder = { bidderId: BidderId; email: NormalizedEmail };
export type ExpireTarget = {
  auctionId: AuctionId;
  attempt: number;
  zone: string;
  raceName: string;
  proofDeadlineAt: Date;
  athlete: ExpireAthlete;
  bidder: ExpireBidder | null;
  wonBid: { bidId: BidId; amountCents: Cents } | null;
  captured: { paymentIntentId: StripePaymentIntentId; amountCents: Cents } | null;
};
export type RemindTarget = {
  auctionId: AuctionId; zone: string; raceName: string; proofDeadlineAt: Date;
  athlete: ExpireAthlete; hasRejectedProof: boolean;
};

findExpirable(now: Date, staleBefore: Date, after: AuctionId | null, limit: number): Promise<ExpireTarget[]>;
loadExpireTarget(auctionId: AuctionId): Promise<ExpireTarget | null>;
findRemindable(now: Date, remindBefore: Date, after: AuctionId | null, limit: number): Promise<RemindTarget[]>;
claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean>;
claimReminder(auctionId: AuctionId, now: Date): Promise<boolean>;
markExpired(input: { auctionId: AuctionId; refund: { bidId: BidId; paymentIntentId: StripePaymentIntentId; amountCents: Cents } | null; processingFeeCents: Cents; refundCents: Cents; athleteId: AthleteId; deadlineAt: Date; claimedAt: Date }): Promise<boolean>;
```

`findExpirable` where: `outcome: 'AWAITING_PROOF'`, `proofDeadlineAt: { lte: now }`, lease free (`expiryClaimedAt: null` or `<= staleBefore` — note: the usecase passes `staleBefore`; adjust signature to `findExpirable(now, after, limit)` with lease filter inside using `staleBeforeFor(now)`? Follow the settle pattern: `findPending(staleBefore, after, limit)` passes `staleBefore`, not `now`. Mirror that: `findExpirable(now, staleBefore, after, limit)`), `OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }]`, `...(after === null ? {} : { id: { gt: after } })`, `orderBy: { id: 'asc' }`. Select: id, `expiryAttempts`, `proofDeadlineAt`, `zone`, `raceEntry.race.name`, `raceEntry.athlete { id, name, email }`, `bids where WON take 1 { id, amountCents, bidder { id, email } }`, `bids.escrowTransactions where type CAPTURED orderBy createdAt desc take 1 { stripePaymentIntentId, amountCents }` for the won bid. `bidder` comes from the won bid (first bidder, for the refund email); `null` when no winner.

`findRemindable` where: `outcome: 'AWAITING_PROOF'`, `proofDeadlineAt: { gt: now, lte: new Date(now + 12h) }` (compute the horizon in the usecase and pass it, or pass `remindBefore`; mirror the settle `staleBefore` style: `findRemindable(now, remindBefore, after, limit)`), `proofReminderSentAt: null`, same proof `OR`. This replaces `SponsorshipProofDb.findExpirable` (E15) — delete that method + the service passthrough in Task 6.

`markExpired` (one `$transaction`): CAS `auction.updateMany({ where: { id, outcome: 'AWAITING_PROOF', proofDeadlineAt: deadlineAt, expiryClaimedAt: claimedAt }, data: { outcome: 'FORFEITED_FEE', processingFeeCents, expiryClaimedAt: null } })`; if `count !== 1` return false (grace won the race or another writer); else if `refund != null` insert `REFUNDED` via `createMany skipDuplicates` with `amountCents = refundCents`; insert `Strike` (`athleteId`, `reason: 'proof_missed_deadline'`, `triggeringAuctionId`). Return true.

`claimReminder`: `updateMany({ where: { id, outcome: 'AWAITING_PROOF', proofReminderSentAt: null }, data: { proofReminderSentAt: now } })` -> `count === 1`.

- [ ] **Step 1:** Write failing unit specs (mocked Prisma) for where-clauses, paging carry, CAS predicates, `skipDuplicates`, and int specs: PENDING not expirable; no-proof + REJECTED expirable; extended deadline not expirable; concurrent `claim` -> one wins; `markExpired` twice -> one row/strike/outcome flip, second returns false; `markExpired` after deadline changed (grace race) -> false; `findRemindable` window boundaries (deadline exactly now+12h in, past deadline out, PENDING out); `claimReminder` second call false.
- [ ] **Step 2:** run unit specs -> FAIL (module missing); int: `npm run test:integration -- expire-proofs` -> FAIL.
- [ ] **Step 3:** Implement. Brand casts (`cents`, `stripePaymentIntentId`, `normalizeEmail`, ids) at the db boundary only.
- [ ] **Step 4:** run unit + int -> PASS; `npm run lint:arch`. **Step 5: Stage.**

---

# Slice S2: stripe refund (branch `hyr-15-b`)

### Task 4: `refundPaymentIntent` port

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`
- Test: none here (adapter spec in Task 5)

**Interfaces:**
- Produces (exported from `src/stripe/stripe-gateway.ts`):

```ts
export type RefundPaymentIntentInput = {
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  auctionId: AuctionId;
  bidId: BidId;
  attempt: number;
};

export type RefundOutcome =
  | { outcome: 'refunded' }
  | { outcome: 'already_refunded' }
  | { outcome: 'refund_not_ready'; reason: string };

abstract refundPaymentIntent(input: RefundPaymentIntentInput): Promise<RefundOutcome>;
```

- [ ] **Step 1:** Add the types + abstract method after `findTransferForAuction`. **Step 2:** `npm run typecheck` fails on `StripeAdapter` (unimplemented) and any hand-written fake gateway — expected; fix in Task 5. **Step 3: Stage (do not stage alone; lands with Task 5).**

### Task 5: Adapter refund implementation

**Files:**
- Modify: `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts` (mock `refundsCreate`, `refundsList` on the fake)

**Interfaces:**
- Consumes: Task 4 port. Produces: working `refundPaymentIntent`.

Behavior: when `attempt > 1`, first `refunds.list({ payment_intent: pi, limit: 1 })` (retry recovery, payout precedent): any refund with `status === 'succeeded'` -> `{ outcome: 'already_refunded' }` without calling create. Otherwise `refunds.create({ payment_intent: pi, amount: refundCents, metadata: { auctionId, bidId, purpose: 'proof_expired_refund' } }, { idempotencyKey: 'trial-refund:<pi>' })`. `succeeded` -> refunded; `pending`/`requires_action`/`failed`/`canceled` -> `{ outcome: 'refund_not_ready', reason: status }` with a `warn` log (PI id + status); any thrown error -> `toDomainError('refundPaymentIntent', error)` (deferred upstream). Confirm `payment_intent`/`amount`/`metadata`/`refunds.create` param names against `node_modules/stripe/esm/resources/Refunds.d.ts` (`RefundCreateParams`) while writing the spec — the spec asserts them.

- [ ] **Step 1: Write failing specs** mirroring the `captureHold` describe block:

```ts
describe('when refunding a payment intent', () => {
  const input = {
    paymentIntentId: stripePaymentIntentId('pi_1'),
    amountCents: cents(941),
    auctionId: auctionId('auction-1'),
    bidId: 'bid-1' as BidId,
    attempt: 1,
  };

  describe('when stripe succeeds', () => {
    beforeEach(() => {
      mocks.refundsCreate.mockResolvedValue({ id: 're_1', status: 'succeeded' });
    });

    it('creates a partial refund with a per-intent idempotency key', async () => {
      await adapter.refundPaymentIntent(input);

      expect(mocks.refundsCreate).toHaveBeenCalledWith(
        {
          payment_intent: 'pi_1',
          amount: 941,
          metadata: { auctionId: 'auction-1', bidId: 'bid-1', purpose: 'proof_expired_refund' },
        },
        { idempotencyKey: 'trial-refund:pi_1' },
      );
    });

    it('reports refunded', async () => {
      await expect(adapter.refundPaymentIntent(input)).resolves.toEqual({ outcome: 'refunded' });
    });
  });

  describe('when the refund is still pending', () => {
    beforeEach(() => {
      mocks.refundsCreate.mockResolvedValue({ id: 're_1', status: 'pending' });
    });

    it('reports refund_not_ready', async () => {
      await expect(adapter.refundPaymentIntent(input)).resolves.toEqual({
        outcome: 'refund_not_ready',
        reason: 'pending',
      });
    });
  });

  describe('when an earlier attempt already refunded', () => {
    beforeEach(() => {
      mocks.refundsList.mockResolvedValue({ data: [{ id: 're_1', status: 'succeeded' }] });
    });

    it('reports already_refunded without creating', async () => {
      await expect(adapter.refundPaymentIntent({ ...input, attempt: 2 })).resolves.toEqual({
        outcome: 'already_refunded',
      });

      expect(mocks.refundsCreate).not.toHaveBeenCalled();
    });
  });

  describe('when stripe is unreachable', () => {
    beforeEach(() => {
      mocks.refundsCreate.mockRejectedValue(stripeFailure('StripeConnectionError'));
    });

    it('throws stripe_unavailable', async () => {
      await expect(adapter.refundPaymentIntent(input)).rejects.toBeInstanceOf(StripeUnavailableError);
    });
  });
});
```

- [ ] **Step 2:** run -> FAIL (`refundPaymentIntent is not a function`). **Step 3: Implement** per the behavior above (no `sleep`/retry; the 5-min lease is the backoff). **Step 4:** run -> PASS; fix hand-written fake gateways in tests (`captureHold` precedent: add `refundPaymentIntent: async () => ({ outcome: 'refunded' })`). **Step 5:** `npm run verify:fast`. **Step 6: Stage.** Message: `feat(stripe): add partial payment-intent refund to the gateway`.

---

# Slice S3: grace + dead-code removal (branch `hyr-15-c`)

### Task 6: Reject extends the deadline; delete dead `findExpirable`

**Files:**
- Modify: `src/auctions/auction-window.ts` (add `PROOF_REJECTION_GRACE_HOURS`)
- Modify: `src/proofs/usecases/review-proof/review-proof.usecase.db.ts` (reject transaction)
- Modify: `src/proofs/usecases/review-proof/review-proof.usecase.db.spec.ts`, `.usecase.db.int.spec.ts` (or the repo's review spec names — match neighbours)
- Modify: `src/proofs/sponsorship-proof.db.ts`, `src/proofs/sponsorship-proof.service.ts` (delete `findExpirable` + passthrough), `src/proofs/sponsorship-proof.db.int.spec.ts` (check for `findExpirable` coverage; remove or move to expire db spec)

**Interfaces:**
- Produces: `PROOF_REJECTION_GRACE_HOURS = 24` in `auction-window.ts` next to `PROOF_WINDOW_HOURS`; `proofDeadlineAfterRejection(currentDeadlineAt, reviewedAt): Date` = `max(current, reviewedAt + 24h)` — put the helper in `auction-window.ts` too (pure, tested), so the db file holds no date arithmetic.
- `ReviewProofUsecaseDb.reject` becomes one `$transaction`: `sponsorshipProof.updateMany` (same where as today) + `auction.updateMany({ where: { id: auctionId, outcome: 'AWAITING_PROOF' }, data: { proofDeadlineAt: proofDeadlineAfterRejection(loadedDeadline, at) } })`. The current deadline must be loaded inside the transaction (select before the updates); if the auction update hits 0 rows (outcome moved), throw the existing miss error so the outer `throwForMiss` path is preserved. `proofDeadlineAt` null on an awaiting auction is the HYR-13 data anomaly: log `error` and keep the original deadline (never extend from null).

- [ ] **Step 1: Failing specs**: helper (`when reviewedAt + 24h is later` extends, `when the deadline is already later` keeps); reject int spec (deadline becomes reviewedAt + 24h in the same txn, never shortened).
- [ ] **Step 2:** run -> FAIL. **Step 3: Implement** helper + reject change; delete dead `findExpirable` + service passthrough (+ its spec cases).
- [ ] **Step 4:** run review specs + `npm run test:integration`, `npm run lint:arch` -> PASS. A submit-inside-grace manual check: reject a proof past its deadline, resubmit as the athlete, confirm succeeds. **Step 5: Stage.** Message: `feat(proofs): extend proof deadline by 24h on rejection`.

---

# Slice S4: expiry usecase + wiring (branch `hyr-15-d`)

### Task 7: Notification kinds + messages + notifier

**Files:**
- Modify: `src/notifications/notifier.ts` (3 kinds)
- Create: `src/auctions/usecases/expire-proofs/expire-messages.ts` (+ `.spec.ts`), `expire-notifier.ts` (+ `.spec.ts`)

**Interfaces:**
- Produces: `'proof_deadline_reminder_athlete'`, `'proof_expired_refund_bidder'`, `'proof_expired_refund_athlete'` in `NotificationKind`; pure builders mirroring `payout-messages.ts` (`payoutSentMessage` shape: zone label, `$` formatting, `Reference: <auctionId>` tail):

```ts
proofDeadlineReminderMessage(context: { auctionId; zone; raceName; athleteName; athleteEmail; proofDeadlineAt }): OutboundMessage
proofExpiredRefundBidderMessage(context: { auctionId; zone; raceName; bidderEmail; refundCents; feeCents }): OutboundMessage
proofExpiredRefundAthleteMessage(context: { auctionId; zone; raceName; athleteEmail; refundCents; feeCents; proofDeadlineAt }): OutboundMessage
```
  - Reminder: subject `Proof due in 12 hours: <zone> at <race>`, body: what happens on expiry (refund minus processing fee), link `${WEB_BASE_URL}/account/proofs` (from `ConfigService`, injected in the notifier like the payout pattern — messages stay pure, the notifier supplies the base URL), `idempotencyKey: '<auctionId>:proof_deadline_reminder_athlete'`.
  - Bidder refund: subject `Your sponsorship payment was refunded`, body: refund amount, fee retained, reason (no proof received by the deadline), contact-support line, `idempotencyKey: '<auctionId>:proof_expired_refund_bidder'`. Needs a `WEB_BASE_URL` link? No — supporting docs only; include `mailto` line as plain text (no env change).
  - Athlete refund: subject `Sponsorship refunded: proof not received`, body: what happened, fee retained, strike recorded, `idempotencyKey: '<auctionId>:proof_expired_refund_athlete'`.
- `ExpireNotifier` (mirrors `PayoutNotifier`): `notifyReminder(target)`, `notifyRefund(target, feeCents, refundCents)` — each try/catch, `warn` with error class name only, never rejects, never logs emails.

- [ ] **Step 1: Failing specs**: message builders (subject contains zone + race, amounts formatted `$X.XX`, idempotency keys, reference tail); notifier (skip-on-null cases, failure never rejects, `attempt` of delivery = 1 per call).
- [ ] **Step 2-4:** Implement, run -> PASS. **Step 5: Stage.** Message: `feat(notifications): add proof expiry message builders`.

### Task 8: `ExpireProofsUsecase` + module

**Files:**
- Create: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.ts` (+ `.usecase.spec.ts`), `expire-proofs.module.ts`, `expire-proofs.usecase.db.ts` changes from Task 3 only if missing (no)
- Test: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.spec.ts`

**Interfaces:**
- Produces:

```ts
export const EXPIRY_LEASE_MILLIS = 300_000;
export const REMINDER_WINDOW_MILLIS = 12 * 3_600_000; // 43_200_000
export type ExpiryTotals = { remindersSent: number; forfeited: number; deferred: number };

export class ExpireProofsUsecase {
  constructor(db: ExpireProofsUsecaseDb, stripe: StripeGateway, notifier: ExpireNotifier) {}
  execute(now: Date): Promise<ExpiryTotals>; // remind pass then expire pass
}
```

Every branch is a nested `describe('when ...')` with setup in its `beforeEach`. Behavior per `expireOne` (mirror `payoutOne`):
  - `claimed = await db.claim(...)`; false -> skip.
  - `target = await db.loadExpireTarget(auctionId)` (Task 3 provides `findExpirable` returning targets; add a `loadExpireTarget(auctionId): Promise<ExpireTarget | null>` single-row read for the claim path — same select as `findExpirable`, where `{ id }`. No other writer can move the row between claim and load except a grace extension, which the commit CAS handles).
  - `wonBid == null || captured == null` -> `error` log (`Auction <id> is awaiting proof but has no winning bid or captured escrow`), return deferred (never forfeit without captured money).
  - `captured.amountCents !== wonBid.amountCents` -> `error` log, deferred.
  - `{ amountCents: feeCents, refundCents } = computeProcessingFee(captured.amountCents)`.
  - `refundCents > 0` -> `refund = await stripe.refundPaymentIntent({ paymentIntentId, amountCents: refundCents, auctionId, bidId, attempt })`; `refund_not_ready` -> `error` log, deferred; `refunded`/`already_refunded` -> proceed. `refundCents === 0` -> skip the Stripe call, pass `refund = null` to the commit.
  - `moved = await db.markExpired({ auctionId, refund: refundCents > 0 ? { bidId, paymentIntentId, amountCents: refundCents } : null, processingFeeCents: feeCents, refundCents, athleteId: target.athlete.athleteId, deadlineAt: target.proofDeadlineAt, claimedAt: now })`; false -> `warn` (another writer / grace won), no notify.
  - true -> `await notifier.notifyRefund(target, feeCents, refundCents)` (bidder skipped when `bidder == null` with a `warn`), `totals.forfeited += 1`.
  - Any throw -> deferred + `error` log (`Auction <id> expiry deferred (attempt <n>): ...`).
- Reminder pass (`remindOne`): `claimed = await db.claimReminder(auctionId, now)`; false -> skip; then `await notifier.notifyReminder(target)`; `totals.remindersSent += 1`. Reminder send failure is isolated inside the notifier (count still increments — at-least-once attempt, at-most-once delivery via the claim).

- [ ] **Step 1: Write failing specs** for every branch above (mocked db/gateway/notifier), e.g.

```ts
describe('when the refund amount is zero', () => {
  beforeEach(() => {
    db.loadExpireTarget.mockResolvedValue(target({ wonBid: { bidId: 'bid-1' as BidId, amountCents: cents(20) }, captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(20) } }));
  });

  it('skips the stripe call and still commits', async () => {
    const totals = await usecase.execute(new Date());

    expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
    expect(totals.forfeited).toBe(1);
  });
});
```

- [ ] **Step 2-4:** Implement exactly the behavior above; `ExpireProofsModule` imports `StripeModule` and `NotificationsModule` (provider selection already handles log/resend from HYR-14), exports `ExpireProofsUsecase`. Run specs + `npm run lint:arch` -> PASS. **Step 5: Stage.**
- [ ] **Step 6: Full happy-path integration** (`expire-then-refund.int.spec.ts`, throwaway Postgres + fake gateway + fake notifier): auction `AWAITING_PROOF` with captured escrow, deadline passed, no proof -> tick -> `FORFEITED_FEE` + `processingFeeCents 59` (for 1000c gross) + `REFUNDED` row `941` + one `Strike('proof_missed_deadline')` + bidder/athlete notifier calls; second tick -> no change; then an auction with a `PENDING` proof past deadline -> untouched. This spec is the slice's proof; write it here, not in S1.

### Task 9: Scheduler wiring + read-model widening

**Files:**
- Modify: `src/auctions/auction.service.ts` (+ `.spec.ts`), `src/auctions/auction-scheduler.task.ts` (+ `.spec.ts`), `src/auctions/auctions.module.ts`, `src/proofs/sponsorship-proof.db.ts` + `.service.ts` (+ specs), `README.md`

**Interfaces:**
- `LifecycleTickResult` gains `remindersSent`, `forfeited`, `expiryDeferred`; `runLifecycleTick` runs `this.guarded('expiry', () => this.expireProofs.execute(now), NO_EXPIRY)` as a fifth `Promise.all` branch; scheduler log line appends `remindersSent=... forfeited=... expiryDeferred=...`.
- `listOwnAwaiting` widens: `where: { outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED', 'FORFEITED_FEE'] } }` and selects `outcome`, `processingFeeCents`, plus `bids { where: { status: 'WON' }, select: { escrowTransactions: { where: { type: 'REFUNDED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { amountCents: true } } } }` reduced to `refundCents` in `OwnProofRecord` (null when no REFUNDED row). Per-bid take 1 needs no auction-level ordering change: the auction `orderBy: proofDeadlineAt asc, id asc` and `take` stay as they are. `ProofsModule` gains nothing (no new dependency).

- [ ] **Step 1:** Extend `auction.service.spec.ts` (expiry runs concurrently, guarded on throw) and `auction-scheduler.task.spec.ts` (log line fields). **Step 2: Implement** wiring. **Step 3: Widen the read model** + specs (`listOwnAwaiting` returns a `FORFEITED_FEE` item with fee/refund; int spec optional — mirror an existing int spec if one covers `listOwnAwaiting`). **Step 4:** `npm run verify`; `npm run test:integration`. **Step 5: Update README** (Auction scheduling section: expiry/reminder/grace semantics + tick counters). **Step 6: Stage.** Message: `feat(auctions): expire proofs without valid media`.

---

# Slice S5: athlete web (branch `hyr-15-e`)

Consume the S4 contract (`GET /athlete/proofs` gains `FORFEITED_FEE` items with `outcome`, `processingFeeCents`, `refundCents`). Mobile first.

### Task 10: Types + badge

**Files:**
- Modify: `web/src/lib/proofs/proof-types.ts`, `web/src/lib/proofs/ProofList.svelte`, `web/src/lib/proofs/ProofList.spec.ts` (or neighbours)

**Interfaces:**
- Produces: `OwnProof` gains `outcome: 'AWAITING_PROOF' | 'PROOF_APPROVED' | 'FORFEITED_FEE'`, `processingFeeCents: number | null`, `refundCents: number | null`. `ProofList` renders for `FORFEITED_FEE` a badge ("Refunded — <fee> processing fee retained") and no `ProofUploadForm` (mirror the existing approved badge pattern).

- [ ] **Step 1: Failing specs**: forfeited item shows badge with formatted fee, never the form; awaiting/approved items unchanged. **Step 2-4:** Implement, run `npm test --workspace web` (or the repo's web test command — match `web/package.json`) -> PASS. **Step 5: Stage.**

### Task 11: End-to-end smoke

**Files:**
- Modify: none expected (`web/src/lib/proofs/proof-api.ts` only if the `listOwn` response decode needs the new fields — check against the S4 DTO; it does, since `OwnProof` decodes from JSON)

- [ ] **Step 1:** Manual check with `/run` against local backend: win an auction in dev data, wait past the deadline (or force `proofDeadlineAt` into the past in dev), run the tick, see the `FORFEITED_FEE` badge on `/account/proofs` and the refund/strike rows in the DB. Record in the PR. **Step 2:** `npm run verify:fast`. **Step 3: Stage.** Message: `feat(web): show refunded state for expired proofs`.

---

## Self-review

Spec coverage: E1 (tasks 8, 9), E2 (7, 8, 9), E3 (task 1), E4 (tasks 4, 5), E5 (task 8), E6 (task 3 `markExpired`), E7 (tasks 2, 3), E8-E10 (task 7 + task 8 reminder pass), E11 (task 6), E12 (task 3 settle insert — atomicity in `markExpired`), E13 (task 8: every expiry path commits a strike), E14 (task 2), E15 (task 6 delete + task 3 replacement), E16 (task 9 read model + tasks 10-11 web), E17 branches (task 3 grace race + task 8 refund-0 + missing winner). Web (tasks 10-11). Testing (per-task specs + task 8 int spec + task 11 smoke). Risks all addressed or named as accepted.

Size caveat: estimates are planner approximations (tests included). If Task 3 (expire db) trends over 550, split `findRemindable` + `claimReminder` into their own slice; they are independent queries.

Unverified assumptions to confirm during build: whether `ExpireProofsModule` needs a new `ConfigService` injection for `WEB_BASE_URL` (HYR-14 provides it — reuse, do not re-validate env); exact `RefundCreateParams` fields in `strip@23.1.0` (listed in Task 5); whether `REFUNDED` ordering by `createdAt desc` vs `id desc` matters for idempotency (Task 3: match the settle `LatestEscrow` pattern).



# HYR-71: Payment reconciliation sweep and payment_intent webhooks - Design Spec

Status: APPROVED 2026-12-07 with all recommended options. HYR-71 ships plan PRs 1 and 2 only (one slice); PRs 3 to 6 (sweep and webhooks) moved to a follow-up ticket.
Linear: HYR-71 (branch `hyr-71`). Plan: `docs/plans/2026-12-07-hyr-71-payment-reconciliation.md`.
Extends: HYR-11 spec section 9 (follow-ups 2, 3, 7), HYR-12 spec section 8 and follow-up 6.
Out of scope: HYR-25 (monitoring and alerting).

## 1. Gaps, verified against `main` at `1dca9f9`

| Ticket claim | Still true? | Evidence |
|---|---|---|
| A fresh close charge can end `processing` / `succeeded` after the auction failed | Yes, and worse than written. `chargeSavedCard` treats any non-`succeeded`, non-`requires_action` status as `declined` after a best-effort cancel whose failure is swallowed. Since HYR-69 a decline also promotes a runner-up, so two bidders could pay for one zone. | `src/stripe/stripe.adapter.ts` `chargeSavedCard` |
| Orphaned or unreleased bid holds | Yes. Failed compensating cancel, failed outbid release, an authorize call whose response was lost, and a failed stale-hold release after settlement all leave a live hold that nothing retries. | `place-bid.usecase.ts` `cancelUnplacedHold`, `releasePrevious`; `settle-auctions.usecase.ts` `releaseStaleHolds` |
| Double charge past the 24 h idempotency window | Yes. Settlement has no attempt cap and retries every 5 minutes with `close-charge:<bidId>`. HYR-66 pins the card, which does not help once Stripe forgets the key: the retry creates a second PaymentIntent. | `settle-auctions.usecase.ts` `chargeSavedCard` |
| `hasActiveAuthorization` is unused | Yes. Only its own spec calls it. `EscrowTransactionDb.findLatestForBid` exists only for it. | `src/escrow/` |

Related finding, not part of this ticket: HYR-70 is only partly wired. `markActionRequired` has no caller and settlement still discards an `authentication_required` intent. The resolver and the `PAYMENT_ACTION_REQUIRED` state exist but are unreachable. This design treats that state as "still collecting" so it stays correct when HYR-70 is finished.

PaymentIntent metadata available today:

| Intent | Metadata | Other marks |
|---|---|---|
| Bid hold | `auctionId`, `bidderId`, `attemptId` | `capture_method: manual`, no `purpose` |
| Close charge | `auctionId`, `bidId`, `bidderId`, `purpose: auction_close_charge` | automatic capture |

## 2. Approaches

| Option | What | Verdict |
|---|---|---|
| (a) Prevent at the source, then a thin sweep and webhook backstop (RECOMMENDED) | Settlement looks for an earlier charge before charging again and no longer declines a `processing` charge. A hourly sweep and a webhook handler share one decision function. | Two of the three money gaps close before any money moves twice. No schema change. |
| (b) Detect and repair only | Leave settlement as is; the sweep finds double or late charges and refunds them. | The bidder is charged twice first. Needs automatic refunds, which are irreversible. Rejected. |
| (c) Local payment-attempt ledger | New table written before every Stripe call, reconciled against Stripe. | Complete, but a migration, writes in three money paths, and Stripe already holds the same record. Rejected as too large. |

## 3. Decisions

### D1: what may reconciliation do on its own?

| Action | Automatic? | Why |
|---|---|---|
| Cancel a superseded hold (bid `OUTBID`, `LOST`, `PAYMENT_FAILED`, `WITHDRAWN`, or the bid was already paid on another intent) | Yes | No money moved. Same call the bid and settlement paths already make. |
| Cancel an orphan hold (no escrow row), older than 15 min, whose `auctionId` and `bidderId` exist in this database | Yes | No money moved. The ownership check stops one environment canceling another's holds when they share a Stripe account. |
| Write the missing `VOIDED` row for a hold Stripe already canceled | Yes | Ledger repair only. |
| Adopt an earlier close charge as the payment | Yes, but only inside settlement, under its lease, before charging | One writer for `CAPTURED` and the outcome change. |
| Refund a stray or duplicate charge | No. Log at `error` for staff | Irreversible. After D2 and D3 the expected volume is about zero, so any hit deserves a human. |
| Cancel a hold with unknown ownership | No. Log | Might belong to another environment. |
| Charge, capture, change an outcome or bid status, write `CAPTURED` / `REFUNDED` | Never (sweep and webhooks) | |

Alternative for refunds: auto-refund a `duplicate_charge` (a second succeeded intent for a bid that already has a `CAPTURED` row). It is the safest automatic refund case, but it adds a refund path, an escrow row rule (one `REFUNDED` per intent) and interplay with disputes. Recommendation: log only; revisit if one ever appears.

### D2: double charge, prevent or detect?

Recommendation: prevent. When the winning bid already has a pinned card (HYR-66), an earlier attempt may have reached Stripe. Before charging, settlement lists the customer's PaymentIntents and keeps those with `purpose: auction_close_charge` and this `bidId`. First attempts (no pin) make no extra call.

| Found (best first) | Settlement does |
|---|---|
| `succeeded`, same amount, nothing refunded, not disputed | marks the auction paid with that intent |
| `succeeded`, other amount or any refund | defers, `error` log (staff) |
| `succeeded`, latest charge disputed | defers, `error` log (staff) |
| `processing` | defers |
| `requires_action` | same as a fresh `authentication_required` today |
| only `canceled` / `requires_payment_method` | same as a decline, with that intent id |
| any other status | defers, `error` log |
| nothing | charges with `close-charge:<bidId>` as today |

If the lookup throws, settlement defers. It never charges without an answer.

More than one unrefunded `succeeded` match also logs `payment_reconciliation_duplicate_charge` (`error`; auction, bid and those intent ids); log only, the table above still applies.

The customer list endpoint is used, not the search endpoint: search is eventually consistent, which is exactly wrong for "did my last request land?". [Assumption to verify in test mode: a just-created intent appears in the list immediately.]

### D3: a fresh charge that returns `processing`

Recommendation: new `CardCharge` outcome `processing`. No cancel, no decline, no runner-up. The auction stays `PAYMENT_PENDING`; the next attempt finds the intent through D2 and acts on its final status. Alternative (today): cancel and decline. Rejected: the cancel usually fails for a processing card charge.

### D4: finding candidates in Stripe

`paymentIntents.list` with `created` between `now - 8 days` and `now - 15 minutes`, `limit: 100`, `expand: data.latest_charge`, cursor `starting_after`. Metadata is filtered in code.

- Search API rejected: eventually consistent, no "has metadata key" query, lower rate limit.
- 8 days covers the life of a card authorization (about 7 days). Anything older is no longer capturable.
- 15 minutes is far above the longest bid placement (Stripe timeout 20 s with 2 retries, transaction timeout 10 s), so an in-flight bid is never mistaken for an orphan.
- Cost: one request per 100 intents per run. No page cap and no stored cursor; every run rescans the window. Stripe read limits (100/s live, 25/s test, [unverified current figures]) are not a concern at one request after another.
- Unreleased holds recorded in the database are covered by the same listing, so no second database-driven sweep.

### D5: cadence and switch

Recommendation: own task, `@Cron('17 * * * *')`, not part of the 60 s lifecycle tick. New `PAYMENT_RECONCILIATION_ENABLED` (default `true`), separate from `AUCTION_SCHEDULER_ENABLED` so canceling can be stopped without stopping auctions. `@Cron` rather than `@Interval(1 h)` so frequent deploys do not starve it. No lease: every action is idempotent; two instances only duplicate reads and log lines.

### D6: which webhook events

| Event | Effect |
|---|---|
| `payment_intent.succeeded` | retrieve the intent live, run the shared decision |
| `payment_intent.canceled` | same (records `VOIDED` for expiry or a dashboard cancel) |
| `payment_intent.payment_failed` | `warn` log only. Declines are handled synchronously by the caller; an SCA attempt that fails can be retried by the bidder until the HYR-70 deadline. No `FAILED` row. |

Recommendation: these three, platform endpoint. The HYR-11 follow-up wanted a `FAILED` row on `payment_failed`; no current path leaves an authorized hold that later "fails", so the row would only record noise. `processing`, `requires_action`, `amount_capturable_updated` are not subscribed.

### D7: out-of-order and duplicate delivery

The event payload supplies only the intent id. Status, amount and refunds come from a live retrieve, ledger state from the database. Order of delivery therefore cannot matter. Duplicate delivery uses the existing `StripeWebhookService` insert/claim/release lease unchanged. `canceled` and `succeeded` are terminal in Stripe.

### D8: where findings go

Recommendation: `error` / `warn` log lines with a stable snake_case code plus ids. No findings table, no email. HYR-25 alerts on the codes. A stray charge is reported every run while it stays inside the 8-day window and unrefunded; the webhook reports it once more at the moment it succeeds. After 8 days only that history remains.

Codes: `payment_reconciliation_stray_charge`, `payment_reconciliation_duplicate_charge`, `payment_reconciliation_processing_stray`, `payment_reconciliation_unknown_hold`, `payment_reconciliation_unknown_charge`, `payment_reconciliation_ledger_mismatch`, `settlement_earlier_charge_unadoptable`.

## 4. Design

### 4.1 Gateway port

```ts
export type IntentStatus =
  | 'succeeded' | 'processing' | 'requires_capture' | 'canceled'
  | 'requires_action' | 'requires_payment_method' | 'other';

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

export type ListIntentsInput = { createdAfter: Date; createdBefore: Date; after: StripePaymentIntentId | null };
export type IntentPage = { intents: IntentSnapshot[]; nextCursor: StripePaymentIntentId | null };

abstract findCloseCharges(customerId: StripeCustomerId, bidId: BidId): Promise<IntentSnapshot[]>;
abstract listIntents(input: ListIntentsInput): Promise<IntentPage>;
abstract retrieveIntent(paymentIntentId: StripePaymentIntentId): Promise<IntentSnapshot>;
// CardCharge gains: { outcome: 'processing'; paymentIntentId: StripePaymentIntentId }
```

HYR-71 ships `IntentSnapshot` without `origin` (it adds `disputed`); `IntentOrigin`, `origin` and the metadata branding below are deferred to HYR-73.

Metadata is branded in the adapter; anything malformed gives `origin: unknown`. `bid_hold` requires `attemptId`, `auctionId`, `bidderId` and `capture_method: manual`.

### 4.2 Reconcile module

`src/auctions/usecases/reconcile-payments/`:

| File | Role |
|---|---|
| `decide-reconciliation.ts` | pure function: (intent, ledger facts) -> action |
| `reconcile-intent.ts` | loads facts, runs the decision, performs the action. Shared by sweep and webhook. |
| `reconcile-payments.usecase.ts` | sweep: window, pages, per-intent error isolation, totals |
| `reconcile-payments.usecase.db.ts` | reads only |

Plus `src/auctions/payment-reconciliation.task.ts` and `src/auctions/payment-intent.handler.ts`. Both call `AuctionService`, which delegates. Writes go through `EscrowTransactionService` (`releaseHold`, new `recordLapsedHold`) and `StripeGateway.cancelHold`. No schema change, no migration, no new dependency.

Ledger facts:

```ts
export type BidFacts = { bidId: BidId; bidStatus: BidStatusCode; auctionOutcome: AuctionOutcomeCode; capturedIntentId: StripePaymentIntentId | null };
export type IntentLedger = BidFacts & { types: EscrowTypeCode[]; amountCents: Cents };

findByIntent(paymentIntentId): Promise<IntentLedger | null>
findBid(bidId): Promise<BidFacts | null>
originExists(auctionId, bidderId): Promise<boolean>
```

### 4.3 Decision table

"Collecting" = bid `WON` and auction `PAYMENT_PENDING` or `PAYMENT_ACTION_REQUIRED`. "Open hold" = an `AUTHORIZED` row and no `VOIDED` / `CAPTURED` row.

| Stripe status | Ledger facts | Action |
|---|---|---|
| `requires_capture` | no row, `bid_hold`, auction and bidder exist | cancel orphan |
| `requires_capture` | no row, `bid_hold`, not ours | flag `unknown_hold` |
| `requires_capture` | no row, other origin | nothing |
| `requires_capture` | open hold, bid superseded or paid on another intent | release hold |
| `requires_capture` | open hold, bid `LEADING` or `WON` | nothing |
| `requires_capture` | rows but not an open hold | flag `ledger_mismatch` |
| `canceled` | open hold | record `VOIDED` |
| `succeeded` | refunded in full | nothing |
| `succeeded` | `CAPTURED` on this intent | nothing |
| `succeeded` | `CAPTURED` on another intent for the bid | flag `duplicate_charge` |
| `succeeded` | collecting | nothing (settlement or resolver will write it) |
| `succeeded` | any other bid state | flag `stray_charge` |
| `succeeded` or `processing` | no bid found, `close_charge` | flag `unknown_charge` |
| `succeeded` or `processing` | no row, `bid_hold`, ours | flag `stray_charge` / `processing_stray` |
| `processing` | not captured and not collecting | flag `processing_stray` |
| anything else | | nothing |

A succeeded intent with neither a row nor recognised metadata is not ours and is ignored.

### 4.4 Races

| Race | Why it is safe |
|---|---|
| Sweep cancels an outbid hold while the bid path releases it | `cancelHold` tolerates already canceled; `VOIDED` inserts skip duplicates. |
| Sweep releases a `LOST` hold while fallback promotes that bid | Settlement releases every `LOST` hold before collecting, and a capture of a canceled hold already falls back to a fresh charge. |
| Sweep sees a hold whose bid transaction is still open | Excluded by the 15 minute minimum age. |
| Close job turns the leader `WON` while the sweep reads | `LEADING` and `WON` holds are never touched. |
| `succeeded` webhook arrives before settlement commits `CAPTURED` | The bid is collecting: no action, no alarm. |
| Settlement lease expires during a slow charge, second worker starts | Same pinned card; lookup finds the intent, or the same idempotency key replays it. Two workers that both see nothing within milliseconds are still protected by the key. |
| Staff refunds a stray charge in the dashboard | `refundedCents >= amountCents` silences the flag. |

### 4.5 Cleanup

Delete `EscrowTransactionService.hasActiveAuthorization`, `EscrowTransactionDb.findLatestForBid` and their specs.

## 5. Testing

Nested `describe('when ...')` throughout. Adapter: request shapes, pagination, metadata branding, `processing`. Settlement: every row of the D2 table, lookup failure, first attempt makes no lookup. Decision function: every row of 4.3. Db: unit query shapes and one Postgres int spec. Sweep: window bounds, paging, one intent failing does not stop the rest. Handler: types, Connect ignored, malformed id, errors propagate. Manual test mode: create a hold with metadata and no row, run the sweep; cancel a hold in the dashboard and confirm the `VOIDED` row; confirm assumption in D2.

## 6. Deploy

1. Optional env `PAYMENT_RECONCILIATION_ENABLED` (default `true`).
2. Subscribe `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed` on the platform endpoint, test and live, after the webhook slice is deployed.
3. The restricted key, if one is used, needs PaymentIntent read (list) and charge read.

## 7. Conflict with PR #97 (HYR-15, open)

Both edit `stripe-gateway.ts`, `stripe.adapter.ts`, `stripe.adapter.spec.ts`, `auction.service.ts` and its spec, `auctions.module.ts`, `README.md`. All additive on both sides, so textual conflicts only. This design does not touch the Prisma schema, `notifier.ts`, `auction-scheduler.task.ts` or `processing-fee`. Recommendation: merge #97 first and rebase; if HYR-71 slice 1 goes first, #97 rebases over a small adapter change. #97 adds partial refunds on captured intents; those have a `CAPTURED` row and are never flagged.

## 8. Risks accepted

- A stray charge is only logged; until HYR-25 exists someone must read logs.
- An orphan hold from before the window (sweep off for more than 8 days) is left to Stripe expiry.
- Environments sharing a Stripe account and a copied database could cancel each other's holds. Do not share both.
- A pre-HYR-66 stuck auction without a pin is not looked up. No public bidding has happened.
- Close charges left in `requires_action` / `requires_payment_method` after a failed cancel stay open in Stripe; no one holds their client secret and no money is held.

## 9. Follow-ups (own tickets)

1. HYR-25: alerts on the D8 codes and on a sweep that has not completed in 3 h.
2. Finish HYR-70 wiring (`markActionRequired` has no caller).
3. Staff view or runbook for refunding flagged charges.
4. Transfer and refund reconciliation (not payment intents).

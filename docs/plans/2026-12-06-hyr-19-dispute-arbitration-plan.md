# HYR-19 Dispute & Arbitration Plan

Date: 2026-12-06
Ticket: HYR-19 "Dispute & Arbitration", Linear `hyr-19`.
Spec: `docs/specs/2026-12-06-hyr-19-dispute-arbitration-design.md` (read it first;
section numbers below refer to it).
Stack base: `main` after HYR-28 + HYR-14 land (this ticket needs `PROOF_APPROVED`,
the `media-url` endpoint, and the payout `CAPTURED` invariant).
Branch: `hyr-19` (rename before any push; never rename after a PR exists).
Linear: move `hyr-19` to **In Progress** when S1 starts; never jump to In Review
until S4 is staged for `/crit`.

## What this ticket is (and is not)

Build the full dispute loop end-to-end (raise → queue → detail → claim →
refund/uphold) behind the hexagonal split, with a new Stripe refund primitive.
**Backend only** — no web pages, no staff UI, no Svelte changes. The API contract
is self-contained in spec section 5 so a frontend (or the future staff web) can be
built against it independently in a later ticket.

Usecase layer: **yes, twice** (`raise-dispute`, `resolve-dispute`). Both operations
have multi-step logic (verification + CAS transaction; Stripe call + three-way
atomic transaction + miss diagnosis) that exceeds "orchestration over db calls".
Queue/detail/claim are thin service + db and stay without a usecase. This mirrors
HYR-28 R11 and the project CLAUDE.md rule.

Migration: **none.** `Dispute`, `DisputeStatus`, `EscrowTransactionType` and the
`[stripePaymentIntentId, type]` unique constraint already exist. `DisputeId` is a
code-only brand addition. Optional queue index parked as spec Q5.

## Slices (each ≤800 lines, stacked in order)

| Slice | Contents | Est. lines | Depends on |
|---|---|---|---|
| S0 | Spec + this plan | — (docs PR) | — |
| S1 | Shared foundation: `DisputeId` brand, Stripe refund gateway + adapter, dispute DTOs | ~550 | S0 |
| S2 | Bidder raise: controller + service + `raise-dispute` usecase/db + module wiring + tests | ~750 | S1 |
| S3 | Staff read side: queue + detail + claim (controller + service + db) + tests | ~550 | S1 (S2's DTOs) |
| S4 | Staff resolve: `resolve-dispute` usecase/db + controllers wired + tests | ~750 | S2, S3 |

Total ~2,600 lines including tests, in 4 code PRs plus the docs PR, stacked
S1 → S2 → S4 (S3 can land before or after S2 — they touch disjoint files except
`DisputesModule`/`DisputeService`, so keep S3 ahead of S4). Review the stack in
order: a staff resolve without the raise path is untestable against real data, and
the raise path without arbitration leaves auctions stuck in `DISPUTED`.

## Slice S1 — Foundation (brand, Stripe refund, DTOs)

Files (new unless noted):

- `src/common/ids.ts` (edit): add `DisputeId = Brand<string, 'DisputeId'>` +
  `disputeId(value)` via `validatedId(value, 'dispute_id_invalid')`, same pattern as
  every sibling. Add a case to `src/common/ids.spec.ts`.
- `src/stripe/stripe-gateway.ts` (edit): add
  `CreateRefundInput = { paymentIntentId: StripePaymentIntentId; amountCents: Cents;
  idempotencyKey: string }` and `abstract createRefund(input: CreateRefundInput):
  Promise<void>`.
- `src/stripe/stripe.adapter.ts` (edit): implement with
  `this.client.refunds.create({ payment_intent: input.paymentIntentId, amount:
  input.amountCents }, { idempotencyKey: \`dispute-refund:${input.idempotencyKey}\` })`
  — decide the key shape once: usecase passes the full key `dispute-refund:<disputeId>`
  (spec section 6); the adapter passes it through verbatim and only logs the returned
  refund id. Wrap via the existing `call()` / `toDomainError` path (no new error
  mapping). A `stripe.refunds.create` signature mismatch against SDK 23.1.0 is a
  build-breaker: verify with `tsc` in this slice.
- `src/stripe/stripe.adapter.spec.ts` (edit): success path (refund id logged,
  correct `payment_intent`/`amount`/key passed to the mocked client), error mapping
  (`StripeCardError` → `StripeRejectedError`, network error →
  `StripeUnavailableError`). Mirror the existing `createTransfer` spec style.
- `src/disputes/dto/raise-dispute.dto.ts`: `{ reason }`, trim `@Transform`,
  `@IsString() @Length(1, 1000)`.
- `src/disputes/dto/resolve-dispute.dto.ts`: `{ resolutionNotes? }`, `@IsOptional()`,
  trim transform, `@Length(1, 1000)` when present (blank handled in the usecase —
  spec section 5.2).

Verify: `npm run` build (`npx tsc --noEmit`), `stripe.adapter.spec.ts` +
`ids.spec.ts` green.

## Slice S2 — Bidder raise

Files:

- `src/disputes/dto/auction-dispute-params.dto.ts`: `:auctionId` →
  `auctionId()`, mirroring `AuctionBidParamsDto`.
- `src/disputes/usecases/raise-dispute/raise-dispute-input.ts`:
  `RaiseDisputeInput = { auctionId: AuctionId; bidderToken: string | undefined;
  reason: string }`, `RaiseDisputeResult = { disputeId: DisputeId; auctionId:
  AuctionId; status: 'OPEN' }`.
- `src/disputes/usecases/raise-dispute/raise-dispute.usecase.db.ts`:
  `RaiseDisputeUsecaseDb` + `findRaiseContext` / `findBidder` (mirroring
  `PlaceBidUsecaseDb.findBidder` — a narrow bidder select, **not** `BidderDb`) /
  `raise` (the CAS transaction of spec section 6). Context type:
  `{ outcome, status, wonBid: { bidId, bidderId, amountCents } | null,
  captured: { paymentIntentId, amountCents } | null, openDispute: { id, status } |
  null }`. All id/money branding happens here.
- `src/disputes/usecases/raise-dispute/raise-dispute.usecase.ts`:
  `RaiseDisputeUsecase` with `execute`: trim reason → `reason_required` if blank;
  load context; bidder verification (`BidderTokenService.verify` +
  `assertCurrent` + `cardedBidder` shape, copied from `PlaceBidUsecase.cardedBidder`
  but **without** the saved-card requirement — a bidder whose card died still owns a
  captured auction; disputing must not require `stripeCustomerId != null`); wrong
  bidder / missing auction → `auction_not_found`; outcome not eligible →
  `dispute_not_eligible`; open dispute exists → `dispute_already_open`; then
  `db.raise`. `Logger` at every throw (project error-code rule).
- `src/disputes/usecases/raise-dispute/raise-dispute.module.ts`: imports
  `BidderTokenModule`, provides usecase + db, exports usecase (mirrors
  `PlaceBidModule` minus Stripe/Escrow).
- `src/disputes/bidder-dispute.controller.ts` (new; **not** inside `BidsModule` —
  disputes own their auction-scoped route):
  `raise(@Param() params, @Body() body, @Headers('x-bidder-token') bidderToken:
  string | undefined)` → `service.raise(...)`, `@Throttle(10/min)`,
  201 default. Controller prefix `auctions/:auctionId/disputes`, `@Post()`.
- `src/disputes/dispute.service.ts` (edit): add `raise(input)` delegating to
  `RaiseDisputeUsecase`; keep `hasOpenDispute` and its db untouched.
- `src/disputes/disputes.module.ts` (edit): add controllers + usecase module import
  + `BidderTokenModule` import. `DisputeService` provider list stays
  `[DisputeService, DisputeDb]`.
- `src/disputes/dispute.db.ts` (edit): no changes in this slice (queue/detail land
  in S3, and the raise path must not touch the shared read db — same discipline as
  `ReviewProofUsecaseDb` being its own class).

Tests (all new):

- `raise-dispute.usecase.spec.ts`: nested `describe` per condition (blank reason,
  unknown/stale token, not-the-winner, ineligible outcome incl. `COMPLETED` and
  already-`DISPUTED`, existing open dispute, happy path, CAS miss → re-diagnosed
  error). The project unit-test rule applies: condition in the `describe`, outcome
  in the `it`.
- `raise-dispute.usecase.db.spec.ts` (Prisma mocked) + `.int.spec.ts` (throwaway
  Postgres): transaction flips `AWAITING_PROOF`→`DISPUTED`, `PROOF_APPROVED`→`DISPUTED`,
  created row fields (`raisedBy` = bidder id, `OPEN`); second raise rolls back;
  concurrent double-raise yields exactly one row (int spec on a real transaction).
- `bidder-dispute.controller.spec.ts`: metadata (prefix, POST, throttle decorator),
  header pass-through, delegation. Mirror `stake-proof-review.controller.spec.ts` /
  `bid-throttle.spec.ts` style (throttler harness not required if only metadata is
  asserted; add a throttle round-trip only if cheap).
- `dispute.service.spec.ts` (edit): `raise` delegation case alongside the existing
  `hasOpenDispute` block.

Verify: full unit suite for `src/disputes` + `tsc` + `eslint`.

## Slice S3 — Staff read side (queue, detail, claim)

Files:

- `src/disputes/dto/dispute-id-params.dto.ts`: `:disputeId` → `disputeId()`.
- `src/disputes/dispute.db.ts` (edit): add `listAwaitingArbitration(limit)`,
  `countAwaitingArbitration()`, `findDetail(disputeId)`, `claim(disputeId):
  Promise<boolean>` (claim = `updateMany where id AND status = 'OPEN'` set
  `ARBITRATION`; when it matches 0, the service reads state to distinguish "already
  `ARBITRATION`" (no-op success) from terminal (409) — mirror
  `ReviewProofUsecase.throwForMiss`). Detail select: dispute + auction
  (`zone, outcome, status, proofDeadlineAt`) + `raceEntry.athlete { id, name }` +
  `raceEntry.race { name, raceDate }` + `bids where WON { id, amountCents,
  bidder { id, email }, escrowTransactions where CAPTURED { stripePaymentIntentId,
  amountCents } }` + `sponsorshipProof { mediaKey, mediaKind, contentType,
  reviewStatus, submittedAt, reviewedBy, reviewedAt } | null`. Types exported from
  the db file (mirrors `sponsorship-proof.db.ts`'s exported record types).
- `src/disputes/staff-dispute.controller.ts` (new): prefix `staff/disputes`,
  `@UseGuards(StaffGuard)`:
  - `GET awaiting-arbitration` → `{ items, pendingTotal }`, `Cache-Control:
    no-store`.
  - `GET :disputeId` → detail, `Cache-Control: no-store`.
  - `POST :disputeId/claim` → 204.
  - `POST :disputeId/refund`, `POST :disputeId/uphold` → wire in S4 (do not
    scaffold empty handlers with behaviors guessed in advance; add the full
    controller in S4, or add the resolve methods here and have S4 only add the
    usecase — pick the second: this slice defines the refund/uphold routes and
    delegates to `service.resolve` taking `{ decision: 'REFUND' | 'UPHOLD', … }`,
    which lands with its usecase in S4. If that ordering complicates the diff, land
    the controller + all five routes together in S4 instead and keep S3 to
    queue/detail/claim — the plan's lean is the first option because controller
    metadata tests then cover the full prefix at once.)
- `src/disputes/dispute.service.ts` (edit): add `listAwaitingArbitration()`,
  `getDetail(disputeId)`, `claim(disputeId)` (claim's miss diagnosis lives here —
  it is service logic without a usecase per D-S1). Queue cap 50 constant exported
  from the service (mirrors `AWAITING_REVIEW_LIMIT`).
- `src/disputes/disputes.module.ts` (edit): register the staff controller.

Tests:

- `dispute.db.spec.ts` + `.int.spec.ts`: queue ordering (oldest first, tie-break
  `id`), cap, `pendingTotal` over resolved rows excluded; detail on AWAITING_PROOF
  with no proof (`proof: null`, escrow present) and PROOF_APPROVED with `APPROVED`
  proof; claim flips `OPEN`→`ARBITRATION`, idempotent second claim, terminal claim
  rejected.
- `staff-dispute.controller.spec.ts`: guard present, `no-store` on GETs, 204 on
  claim, delegation. Mirror `staff-proof-review.controller.spec.ts`.
- `dispute.service.spec.ts` (edit): list passthrough, detail 404, claim idempotency
  + terminal conflict.

Verify: unit suite + `tsc` + `eslint`.

## Slice S4 — Staff resolve (refund / uphold)

Files:

- `src/disputes/usecases/resolve-dispute/resolve-dispute-input.ts`:
  `ResolveDisputeInput = { disputeId: DisputeId; decision: 'REFUND' | 'UPHOLD';
  resolutionNotes: string | null }` (notes already trim-normalized to `null` by the
  service or, better, by the usecase — decide in implementation; one place only).
- `src/disputes/usecases/resolve-dispute/resolve-dispute.usecase.db.ts`:
  `ResolveDisputeUsecaseDb` + `findResolveContext` + `refund` + `uphold` transactions
  per spec section 6. The uphold target outcome is **passed in** by the usecase
  (computed from `proof.reviewStatus`), per spec section 6. `ResolveContext` type:
  `{ disputeId, status, auctionId, outcome, transferId: StripeTransferId | null,
  wonBid: { bidId, amountCents } | null, captured: { paymentIntentId, amountCents }
  | null, proofStatus: SponsorshipProofStatusCode | null }`.
- `src/disputes/usecases/resolve-dispute/resolve-dispute.usecase.ts`:
  `ResolveDisputeUsecase` (injects db + `StripeGateway`):
  - load context; `null` → `dispute_not_found`; terminal → `dispute_already_resolved`;
    outcome ≠ `DISPUTED` (data drift) → `dispute_already_resolved` is wrong; use
    `ConflictError('dispute_not_actionable')` with an error log (this is the drift
    catch; it should never fire under correct use).
  - refund branch: assert `captured` present and `captured.amountCents === wonBid.amountCents`
    (null or mismatch → `InvalidValueError('captured_amount_mismatch')` + error log);
    assert `transferId == null` (else `ConflictError('dispute_refund_blocked')` +
    error log, per spec section 8); call `stripe.createRefund({ paymentIntentId,
    amountCents, idempotencyKey: \`dispute-refund:${disputeId}\` })` **before** the
    db call; then `db.refund(...)`. Do not catch Stripe errors — they propagate as
    502/422 with zero DB writes.
  - uphold branch: `targetOutcome = ctx.proofStatus === 'APPROVED' ? 'PROOF_APPROVED'
    : 'AWAITING_PROOF'` (the D-U2 rule, unit-tested directly); then
    `db.uphold(...)`. No Stripe calls on this branch.
  - media proof-status verification: claim/resolve do **not** echo `mediaKey`
    (unlike proof review's `reviewedMediaKey`). The proof cannot be replaced while
    disputed (submit requires `AWAITING_PROOF`), so there is nothing to race; the
    context-load is authoritative.
- `src/disputes/usecases/resolve-dispute/resolve-dispute.module.ts`: imports
  `StripeModule`, provides usecase + db, exports usecase.
- `src/disputes/dispute.service.ts` (edit): add `resolve(input)` delegating to the
  usecase.
- `src/disputes/disputes.module.ts` (edit): import the resolve usecase module.
- `src/disputes/staff-dispute.controller.ts` (edit — or new in S3 per S3 note):
  `POST :disputeId/refund` + `POST :disputeId/uphold`, body `ResolveDisputeDto`,
  204.

Tests:

- `resolve-dispute.usecase.spec.ts`: each branch × each context (happy refund:
  Stripe called with captured PI + full amount + exact idempotency key, and the key
  string is asserted literally; Stripe throws → db not called; amount mismatch →
  no Stripe call; transfer present → `dispute_refund_blocked`, no Stripe call;
  uphold targets both ways; already-resolved/404/terminal paths). Ordering
  assertion: `stripe.createRefund` resolves before `db.refund` (assert call order).
- `resolve-dispute.usecase.db.spec.ts` + `.int.spec.ts` (real Postgres): refund tx
  writes all three rows atomically and rolls back fully when the dispute CAS misses;
  one `REFUNDED` row even under `skipDuplicates` retry; uphold restores both
  outcomes; concurrent double-refund yields one winner with the other getting a
  clean miss (int spec). Assert `Auction.status` stays `CLOSED` through every path.
- `stripe.adapter.spec.ts` additions from S1 already cover the gateway; add one
  integration seam test in the resolve int spec that the full refund path uses the
  mocked StripeGateway (not a live Stripe call). **Never** hit the real Stripe API
  from tests.

Verify (final gate, all slices): `npm run build` / `npx tsc --noEmit`,
`npm run lint` (ESLint incl. `explicit-function-return-type`), full Vitest unit
suite, integration suite with the repo's throwaway-Postgres setup (`*.int.spec.ts`,
skipIf unreachable per HYR-28 precedent), openapi/contract check if the repo has
one. Smoke: raise → staff queue shows it → claim → refund → auction `REFUNDED`,
one `REFUNDED` row, outcome no longer selectable by payout/expiry; and the uphold
mirror. Do not close the ticket unless the restore-to-`PROOF_APPROVED` path pays
out on the next lifecycle tick (end-to-end check against HYR-14's batch).

## Interactions you must not break (regression checklist)

- `DisputeService.hasOpenDispute` signature and `DisputeDb.findOpenForAuction`
  semantics are unchanged (both are consumed by this ticket's pre-flights; nothing
  else calls them, but do not "simplify" the status pair).
- `PROOF_APPROVED` must never be reachable from `DISPUTED` except through uphold;
  `REFUNDED` only through refund resolve. If a spec review asks "why not also allow
  the payout batch to handle `DISPUTED`?", the answer is D-R1 + core spec 5.6.
- The `EscrowTransaction` unique constraint `[stripePaymentIntentId, type]` is the
  load-bearing "exactly one" guarantee — the refund write must use `createMany` +
  `skipDuplicates` like `CAPTURED`, not a bare `create`.
- Bidder raise must NOT require a saved card (D-R2 note). Do not copy the
  `card_required` check from `PlaceBidUsecase`.

## Resolved-on-judgment decisions needing a casual nod (not blocking)

1. Disputes are pre-payout only; COMPLETED is ineligible (spec Q1 — user-facing
   behavior, ask before build if in doubt).
2. `raisedBy` stores the raw `BidderId` string, no role prefix (schema has no FK;
   only bidders raise, so no ambiguity).
3. Resolve accepts `OPEN` without a prior claim; claim is informational (D-A2).
4. Full captured amount only; no processing-fee holdback on dispute refunds.
5. Anonymous claims (no `claimedBy` column) and no bidder-side `GET` — both parked
   as follow-ups, not this ticket.

## Line estimates (recap, tests included)

S1 ~550 (Stripe refund ≈ 250 incl. spec, brand ≈ 40, DTOs ≈ 80, gateway type ≈ 30).
S2 ~750 (usecase ≈ 250, usecase.db ≈ 160, controller ≈ 60, module ≈ 40, specs ≈ 240).
S3 ~550 (db ≈ 150, controller ≈ 90, service ≈ 80, specs ≈ 230).
S4 ~750 (usecase ≈ 220, usecase.db ≈ 220, module/service/controller ≈ 60, specs ≈ 250 —
int specs dominate). If S2 or S4 exceeds 800 in practice, carve the int specs into
their own PR rather than merging over the cap.

## Amendment 2026-12-06 (review must-fix, S4)

Uphold is fenced against a concurrent refund: the resolve context flags
`hasRefunded` (ledger `REFUNDED` row for the won bid), the usecase consults
`StripeGateway.hasRefund` (`stripe.refunds.list`) before the uphold tx, and
the uphold tx re-checks for a `REFUNDED` row on the captured PI and returns
`{ resolved: false, blocked: true }`. Any fence hit throws
`409 dispute_refund_blocked`; uphold never restores `PROOF_APPROVED`/
`AWAITING_PROOF` on refunded funds. D-M1 (Stripe-before-DB for refund) is
unchanged. `UpholdInput` gains `paymentIntentId` (nullable; null skips the
in-tx check). Residual: the Stripe read is eventually consistent and later
dashboard refunds slip through.

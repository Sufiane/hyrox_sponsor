# HYR-19 Dispute & Arbitration Design

Date: 2026-12-06
Ticket: HYR-19 "Dispute & Arbitration". No description on the ticket; everything below is
derived from the core spec (5.6), the schema, and the sibling ticket specs (HYR-13, HYR-28,
HYR-14, HYR-15 as referenced there). This spec was produced by the planner subagent without a
live interview.
Status: design decided by the planner; items marked OPEN in section 10 need a user nod before
build. Everything not marked OPEN follows existing decisions or is a planner judgment call
recorded in the decisions table (section 4).
Plan: `docs/plans/2026-12-06-hyr-19-dispute-arbitration-plan.md`.

## 1. Context (what already exists)

Verified directly in the repository:

- `Dispute` (`prisma/schema.prisma` lines 390-413): `id` (cuid), `auctionId` FK,
  `raisedBy` (`String`, no FK — semantics undefined today), `reason` (`String`),
  `status` (`DisputeStatus`: `OPEN` / `ARBITRATION` / `RESOLVED_REFUND` /
  `RESOLVED_UPHELD`, default `OPEN`), `resolutionNotes` (nullable), `createdAt`,
  `resolvedAt` (nullable). Index `@@index([auctionId, status])`. No `@@unique` on
  `auctionId`, so one-open-per-auction must be enforced in code (see section 6).
- `AuctionOutcome` includes `DISPUTED`; `EscrowTransactionType` includes `REFUNDED`.
  Nothing in `src/` currently writes either value: `grep -rn "DISPUTED"` outside specs
  returns only `DisputeService.hasOpenDispute`'s status pair, and `REFUNDED` appears
  nowhere in `src/` (only `AUTHORIZED`/`VOIDED` in `src/escrow/` and `CAPTURED` in
  `settle-auctions.usecase.db.ts`).
- `src/disputes/` has exactly three files: `DisputeDb.findOpenForAuction` (status in
  `OPEN, ARBITRATION`), `DisputeService.hasOpenDispute`, `DisputesModule` (service + db,
  exported for other modules). No controller, no DTO, no usecase, no staff endpoint.
  `hasOpenDispute` has no callers today (only its own spec references it).
- Core spec 5.6 (locked, section 7 judgment call 12): `RESOLVED_REFUND` creates exactly
  one new `EscrowTransaction` (`bidId` = winning bid, `type = REFUNDED`,
  `amountCents` = captured amount) and flips `Auction.outcome` `DISPUTED` -> `REFUNDED`
  (terminal). Arbitration never reopens bidding — only `outcome` mutates, `status` stays
  `CLOSED`. No dispute-raising actor, no eligible outcomes, no `RESOLVED_UPHELD`
  outcome flip, and no `OPEN` -> `ARBITRATION` transition are defined in the core spec.
- HYR-13 spec section 2: "Dispute raising by the bidder" is a listed non-goal ("own
  ticket"). HYR-13 never emits a dispute.
- HYR-28 (shipped): `GET /staff/proofs/:auctionId/media-url` returns a short-lived
  signed GET URL for any existing proof regardless of status (rationale stated in the
  spec: "so HYR-19 arbitration can view approved and rejected proofs without new code").
  `ReviewProofUsecase` CASes on `outcome = AWAITING_PROOF`; once an auction is
  `DISPUTED`, review fails with `409 proof_not_awaiting`. Approved proofs are locked
  against resubmission (`proof_already_approved`); the review-only-latest-decision rule
  means no review history is available to arbitration beyond the latest holder of
  `reviewedBy`/`reviewedAt`.
- HYR-14 (shipped, see its spec sections 2 and Q8): payout selects only
  `outcome = PROOF_APPROVED` (`PayoutAuctionsUsecaseDb.findDue`), moves it to
  `COMPLETED` with `commissionCents` (15%, $5 min), a Stripe Transfer via
  `createTransfer` (`source_transaction`), `stripeTransferId`, `paidOutAt`, and an
  `Athlete.lifetimeSponsorshipCents` increment. `DISPUTED` is outside the payout
  selection, so a disputed auction can never be paid out; `REFUNDED` is likewise
  outside it. Refunds are explicitly out of HYR-14 ("refunds stay in HYR-15 / HYR-19").
- HYR-15 (no spec yet; referenced in HYR-13/HYR-28/HYR-14): expiry job consumes
  `findExpirable` (`outcome = AWAITING_PROOF AND proofDeadlineAt <= now AND (no proof
  OR REJECTED)`). A `PENDING` proof is never expired by the clock. HYR-15's expiry
  write must CAS on `AWAITING_PROOF`, so a dispute that flips the outcome first wins
  over expiry and vice versa — disjoint by construction, same reasoning HYR-28 gives
  for its own approve/expiry race.
- Bidder auth (`src/bidders/`, `src/common/bidder-token.ts`): bidders carry only an
  email (upserted on first bid, no password). `BidderTokenService` verifies an
  `x-bidder-token` header (HS256 JWT, `sub = BidderId`, `ver = tokenVersion`) and
  `assertCurrent` rejects stale `tokenVersion`. There is no bidder guard — the
  `PlaceBidUsecase` verifies the header inline, loads the bidder, and rejects with
  `bidder_token_required` when unknown. `BidController` is
  `POST /auctions/:auctionId/bids`, throttled 10/min, reading the header directly.
- Staff auth (`src/staff-auth/`): `StaffGuard` (Bearer access token) +
  `@CurrentStaffId()`, no roles (HYR-28 R1, HYR-33 pattern). Staff controllers live at
  `staff/proofs` (`StaffProofReviewController`) and `staff/race-entries`
  (`StaffRaceEntryReviewController`), return 204 on decision POSTs, `Cache-Control:
  no-store` on URL-returning GETs, no `@Throttle` on staff routes.
- Stripe gateway (`src/stripe/stripe-gateway.ts`, `stripe.adapter.ts`, Stripe SDK
  23.1.0): holds (`authorizeHold`, `cancelHold`, `captureHold`), settlement card
  charge (`chargeSavedCard`), Connect transfers (`createTransfer`,
  `findTransferForAuction`), setup intents, and webhook verification only. **No refund
  method exists**, and `EscrowTransactionService` only knows `hasActiveAuthorization`
  and `releaseHold` (void). A post-capture refund is therefore greenfield Stripe work
  in this ticket — there is no existing "ledger-only refund" to copy.
- Settlement (HYR-12, `settle-auctions.usecase.db.ts`): on success writes one
  `EscrowTransaction` (`CAPTURED`, `createMany` + `skipDuplicates`, unique on
  `[stripePaymentIntentId, type]`) and flips the auction to `AWAITING_PROOF` with
  `proofDeadlineAt`. `PAID` auctions have exactly one `WON` bid (HYR-69) and, once
  settled, one `CAPTURED` escrow row pointing at it (the payout usecase asserts
  `captured.amountCents === wonBid.amountCents` and defers otherwise).
- Validation: `ValidationPipe` is global (`whitelist`, `forbidNonWhitelisted`,
  `transform`, `BadRequestException('validation_failed')`). DTOs use
  `@Transform` + validating constructors from `src/common` for branded scalars
  (`auctionId`, `sponsorshipProofKey`, …), mirroring `RejectProofDto` (trimmed reason,
  `@Length(1, 500)`). Domain errors are snake_case codes mapped by
  `DomainErrorFilter` (`InvalidValueError` 400, `UnauthorizedError` 401,
  `ForbiddenError` 403, `NotFoundError` 404, `ConflictError` 409, Stripe errors 502 /
  422).
- `DisputeId` does **not** exist in `src/common/ids.ts` today (only `AthleteId`,
  `RaceId`, `AuctionId`, `BidId`, `BidderId`, `RaceEntryId`, `RaceResultId`,
  `SponsorshipProofId`, `StaffId`, `StaffRefreshTokenId`). It must be added (see
  section 6).

## 2. Goals

- A **winning, captured bidder** can raise one dispute on a captured auction whose
  `outcome` is `AWAITING_PROOF` or `PROOF_APPROVED`, with a free-text reason. The
  auction flips to `DISPUTED`, the `Dispute` row is `OPEN`, and every money-moving
  flow (proof review, payout, HYR-15 expiry) stops touching it.
- **Staff** can list actionable disputes (`OPEN` + `ARBITRATION`, oldest first), view
  one dispute in detail (dispute, auction, athlete, bidder, proof summary), claim it
  (`OPEN` -> `ARBITRATION`), and resolve it either way: refund-the-bidder or uphold.
- Refund resolution does the full loop: Stripe refund of the captured PaymentIntent
  (idempotent), exactly one ledger `EscrowTransaction` row (`REFUNDED`, captured
  amount, winning-bid id, same PaymentIntent id), and auction `DISPUTED` -> `REFUNDED`
  (terminal). Uphold restores the auction to its pre-dispute money state (see D-U2).
- The `Dispute` enum's `OPEN`/`ARBITRATION` distinction is given a concrete meaning
  (D-A1/D-A2) without a schema change.

## 3. Non-goals (own tickets or later)

- **Post-payout (COMPLETED) disputes / transfer clawback.** A `COMPLETED` auction has
  a live Stripe Transfer to the athlete. Reversing it needs transfer-reversal design
  (or a compensating transfer) that the core spec never describes and `StripeGateway`
  has no primitive for. MVP disputes cover pre-payout states only (D-R1). This is the
  single largest scope decision in this spec; it is flagged OPEN (Q1) because it
  trades bidder safety for ticket size. If a dispute is raised against a `COMPLETED`
  auction, the API rejects it with `409 dispute_not_eligible`.
- **Athlete-raised or loser-raised disputes.** Only the bidder whose `WON` bid was
  captured has standing (D-R2). An athlete who wants a payout blocker's removal uses
  staff review (approve) instead of disputing their own proof.
- **Partial refunds, per-zone fee refunds, dispute-fee retention.** Full captured
  amount only (D-M2). Core spec 5.6 specifies "amountCents = captured amount"; a
  processing-fee-on-dispute-refund rule would need its own design and is not in the
  core spec.
- **Notifications** (bidder "dispute received / resolved", athlete "disputed / upheld").
  HYR-13 already parked proof notifications as a separate ticket with new
  `NotificationKind` values; dispute notifications are the same follow-up, not a
  stretch goal of this ticket.
- **Strikes / trust score** effects of disputes (misrepresentation strike on uphold,
  trust events). `Strike` has a reserved nullable column precisely for future
  semantics; nothing in the core spec attaches a strike to arbitration. Out.
- **Staff web UI, roles, per-reviewer assignment/claimedBy tracking.** Same as HYR-28
  OPEN Q1: API only, any active staff can arbitrate any dispute. Claim is a status
  flip with the claimer visible only in logs (D-A2); persisting `claimedBy` would
  need a `Dispute` column change, parked as OPEN Q2.
- **Bidder-side dispute history / status polling endpoints.** Raise returns the
  dispute id + status; the bidder learns the outcome out-of-band until notifications
  ship. A `GET /auctions/:auctionId/disputes/mine` read is a one-method follow-up,
  listed in section 10 (Q3) but not built here.
- **Reason taxonomy.** Free text (1–1000 chars). Structured categories
  (no-placement / wrong-zone / other) are a moderation-analytics feature, not a
  correctness requirement. Parked as OPEN Q4.
- **Review-history forensics.** Only the latest proof decision survives resubmission
  (HYR-28 R13). Arbitration judges the current proof; a `proof_reviews` table is not
  built. A proof replaced *after* the dispute was raised is impossible anyway:
  submit requires `outcome = AWAITING_PROOF`, and a disputed auction is `DISPUTED`.

## 4. Decisions

| # | Question | Decision | Rationale |
|---|---|---|---|
| D-R1 | Eligible auction outcomes for raising | `AWAITING_PROOF` and `PROOF_APPROVED` only. All other outcomes (`PENDING`, `PAYMENT_*`, `NO_SALE`, `DISPUTED`, `REFUNDED`, `FORFEITED_FEE`, `COMPLETED`) reject with `409 dispute_not_eligible`. | Both eligible states have exactly one `CAPTURED` escrow row and no Stripe Transfer yet, so "refund the captured amount" is well-defined with one Stripe call and one ledger row. `DISPUTED` is excluded by the CAS itself; `REFUNDED` is terminal; pre-capture states have no captured money to refund. `COMPLETED` needs transfer reversal (Q1). HYR-28 section 5 already foreshadows transitions "away from `PROOF_APPROVED` or `AWAITING_PROOF` to `DISPUTED`". |
| D-R2 | Who may raise (and `raisedBy` semantics) | The bidder holding the auction's `WON` bid. `raisedBy` stores that bidder's `BidderId` as its string value (no prefix, no FK). | The winner is the only bidder whose money is captured. Losers' holds were voided; giving them standing invites serial harassment disputes. The column is a bare `String` with no FK today, so storing the bidder id keeps this ticket to zero schema changes. Since only bidders may raise, no role prefix is needed to disambiguate. Staff resolve with the bidder resolved via the `WON` bid join, so the id is sufficient for the staff detail view. |
| D-R3 | Bidder raising route | `POST /auctions/:auctionId/disputes` with `x-bidder-token`, throttle 10/min. | Mirrors `BidController` (`POST /auctions/:auctionId/bids`): auction-scoped, header token, no guard. Reuses `BidderTokenService.verify` + `assertCurrent` inline exactly as `PlaceBidUsecase` does. Body: `{ reason }` (see section 5). Returns 201 `{ disputeId, auctionId, status }`. |
| D-R4 | One open dispute per auction | Enforced by the raise transaction's CAS on `outcome` (only non-`DISPUTED` outcomes can flip to `DISPUTED`), plus a pre-flight `findOpenForAuction` check that maps the common case to `409 dispute_already_open`. | The schema has no partial unique index on open disputes, and this ticket must not take a hand-written migration for one (core spec 6 migrations policy). The auction-CAS alone already makes concurrent double-raises correct; the pre-flight check only improves the error code. Re-raising after `RESOLVED_UPHELD` is allowed because uphold restores an eligible outcome — there is no "one dispute ever" rule. |
| D-M1 | Where the refund happens | New `StripeGateway.createRefund({ paymentIntentId, amountCents, idempotencyKey })` + adapter (`stripe.refunds.create({ payment_intent, amount }, { idempotencyKey })`). Called **before** the write transaction, from the resolve usecase. | No refund primitive exists; refunds are real money movement, so a "ledger-only" path (the HYR-15-shaped alternative this spec was asked to consider) would leave the bidder charged and the ledger lying. Pre-write ordering means a Stripe failure leaves DB state untouched and retryable; a DB failure after a successful refund is safe because the idempotency key (`dispute-refund:<disputeId>`) collapses retries to one refund (section 8). |
| D-M2 | Refund amount | The full `CAPTURED` escrow amount for the winning bid, verified equal to the `WON` bid amount before any Stripe call (same assertion the payout usecase makes; mismatch defers with an error log, no refund, no resolve). | Core spec 5.6 locks this ("amountCents = captured amount"). `commissionCents` is always null pre-payout, so no fee math is involved. Partial amounts are out (section 3). |
| D-M3 | Ledger + terminal flip atomicity | Refund resolve is one `$transaction` (usecase-db method): dispute `RESOLVED_REFUND` + `EscrowTransaction REFUNDED` (`createMany` + `skipDuplicates`, same `[stripePaymentIntentId, type]` unique pattern as `CAPTURED`) + auction `DISPUTED` -> `REFUNDED`. Any CAS miss rolls everything back and diagnoses the miss (section 8). | "Exactly one" (core spec) is guaranteed by the unique constraint + idempotent Stripe call; atomicity guarantees a resolved dispute without a ledger row (or vice versa) is impossible. |
| D-U1 | Refund only from actionable states | Resolve CASes on `dispute.status IN (OPEN, ARBITRATION)` **and** `auction.outcome = DISPUTED`. Already-resolved disputes reject with `409 dispute_already_resolved`. | Two staff resolving the same dispute race to one winner; the loser's DB transaction rolls back and they see a clean conflict instead of corrupting a terminal state. |
| D-U2 | What `RESOLVED_UPHELD` restores | `DISPUTED` -> `PROOF_APPROVED` when the auction's `SponsorshipProof.reviewStatus = APPROVED`, otherwise `AWAITING_PROOF` (including no-proof). Derived inside the resolve transaction from the proof row. | This is forced, not a preference: an uphold that always returned `AWAITING_PROOF` would strand an `APPROVED` proof forever, because review requires `PENDING` + `AWAITING_PROOF` and payout requires `PROOF_APPROVED` — the auction could never move again. Deriving from the proof row restores exactly the pre-dispute state (proof `APPROVED` implies the auction was `PROOF_APPROVED` when the dispute froze it; `PENDING` re-enters the staff review queue; `REJECTED` re-enables athlete resubmission before the deadline). No new column is needed. |
| D-A1 | Staff routes | Backend only, `StaffGuard`, mirroring HYR-28/HYR-33: list, detail, claim, refund, uphold — two decision endpoints, not one resolve endpoint with a `decision` field. | `POST :auctionId/approve` + `POST :auctionId/reject` (HYR-28) and the bib-review pair are the established staff-decision shape; staff client code and the (future) staff web share the exact same mental model. Addressing by `disputeId` rather than `auctionId` removes ambiguity once an auction accumulates resolved disputes. |
| D-A2 | `OPEN` vs `ARBITRATION` | Raising creates `OPEN`. `POST /staff/disputes/:disputeId/claim` flips `OPEN` -> `ARBITRATION` (idempotent; claiming an already-`ARBITRATION` dispute is a no-op success). Resolve accepts **either** `OPEN` or `ARBITRATION` — claiming is a "someone is on this" signal, not a lock. | `hasOpenDispute` already treats both as open, and the queue lists both, so neither state can be a jail. A mandatory claim step would add a round trip for zero correctness gain (the resolve CAS is the real arbiter). The claimer is logged, not stored — `Dispute` has no `claimedBy` column and adding one is parked (Q2). Any active staff may claim any dispute (no roles, HYR-28 R1). |
| D-A3 | Staff proof viewing | No new storage code. Staff view media via the existing `GET /staff/proofs/:auctionId/media-url` (HYR-28 R8). The dispute detail response carries the proof summary (`mediaKey`, `mediaKind`, `contentType`, `reviewStatus`, `submittedAt`) so the client knows which object it is viewing; the URL is fetched separately. | HYR-28 built media-url precisely for this ("arbitration can view approved and rejected proofs without new code"). Duplicating a signed-URL path in the disputes module would create a second TTL policy for the same objects. |
| D-S1 | Usecase layer | Warranted, twice: `raise-dispute` and `resolve-dispute` (each: usecase + usecase.db + input type + module), same split as `review-proof`. Queue/detail/claim stay thin in `DisputeService` + `DisputeDb`. | Raise and resolve each have multi-step logic (bidder verification + eligibility + CAS transaction; Stripe call + three-way transaction + miss diagnosis) that outgrows "orchestration over db calls" per the project CLAUDE.md rule. Claim is a single `updateMany` and does not deserve a usecase. This is the same judgment HYR-28 R11 made for review. |
| D-S2 | Migration | **None.** No schema change, no `ALTER TYPE`. `DisputeId` brand + validation error codes are code-only. Optional follow-up index on `(status, created_at)` for queue performance if volume ever warrants it (Q5). | All models, enums, and the unique constraint the refund needs already exist. Hand-written migrations are the most expensive artifact in this repo; skipping one entirely is worth more than the micro-optimization. |
| D-S3 | Bidder identity in staff responses | Staff detail includes `bidderId` + `bidderEmail` (resolved via the `WON` bid) and `athleteId` + `athleteName`. Bidder responses (raise) contain no athlete or staff data. Queue items include athlete name/race/zone but **not** bidder identity (see section 9). | Arbitration without knowing who raised is impossible; queue-without-bidder matches the HYR-28 queue rule ("never bidder identity or bid amounts") and keeps PII out of the list that gets screenshotted in standups. |

## 5. HTTP contract

All errors are snake_case codes via `DomainErrorFilter`; DTO validation failures are
`400 validation_failed` from the global pipe. Success bodies are JSON unless noted.

### 5.1 Bidder routes

Auth: `x-bidder-token` header, verified inline (`BidderTokenService.verify` +
`assertCurrent` against the bidder row, `tokenVersion` fresh). Unknown/stale token:
`401 bidder_token_required` / `401 bidder_token_stale` (same codes the place-bid path
throws through the filter — `UnauthorizedError` mapping; exact stale-token code mirrors
whatever `assertCurrent` throws today, no new code invented here).

| Route | Body | Success | Errors |
|---|---|---|---|
| `POST /auctions/:auctionId/disputes` | `{ reason: string }` trimmed, 1–1000 chars | `201 { disputeId, auctionId, status: 'OPEN' }` | `400 validation_failed`, `400 reason_required` (blank after trim), `401 bidder_token_required`, `404 auction_not_found` (no such auction **or** caller is not the `WON` bidder), `409 dispute_not_eligible` (outcome not in `AWAITING_PROOF`/`PROOF_APPROVED`, incl. already `DISPUTED`), `409 dispute_already_open` (an `OPEN`/`ARBITRATION` dispute already exists), throttle exceeded (default throttler response) |

- `reason` is validated by DTO (`@Length(1, 1000)` after trim transform) and re-checked
  in the usecase (`reason_required`, mirroring `rejection_reason_required`).
- Throttle: `@Throttle` 10/min (same constant shape as `PLACE_BID_LIMIT`; a separate
  `RAISE_DISPUTE_LIMIT` constant in the bidder dispute controller).
- Caching: no sensitive body; default cache policy is fine. The response includes no
  athlete, staff, or other-bidder data.

### 5.2 Staff routes (all `StaffGuard`, Bearer staff token)

| Route | Body | Success | Errors |
|---|---|---|---|
| `GET /staff/disputes/awaiting-arbitration` | none | `200 { items, pendingTotal }`, `Cache-Control: no-store` | `401 invalid_token` |
| `GET /staff/disputes/:disputeId` | none | `200 <detail>` (section 5.3), `Cache-Control: no-store` | `401`, `404 dispute_not_found` |
| `POST /staff/disputes/:disputeId/claim` | none | `204` | `401`, `404 dispute_not_found`, `409 dispute_already_resolved` |
| `POST /staff/disputes/:disputeId/refund` | `{ resolutionNotes? }` trimmed 1–1000 if present | `204` | `401`, `400 validation_failed`, `404 dispute_not_found`, `409 dispute_already_resolved`, `502` Stripe codes (below) |
| `POST /staff/disputes/:disputeId/uphold` | `{ resolutionNotes? }` trimmed 1–1000 if present | `204` | same as refund minus the Stripe codes |

- No `@Throttle` on staff routes (same as HYR-28).
- `resolutionNotes` stored trimmed, or `null` when omitted/blank. Blank-string body
  field (`""`) normalizes to `null` rather than erroring: notes are optional, and an
  empty notes box in a staff client must not 400.
- `GET /staff/disputes/awaiting-arbitration` items (oldest `createdAt` first,
  tie-break `id`, cap 50, `pendingTotal` counts all matching):
  `{ disputeId, auctionId, raisedByBidderId, reason, status, createdAt, athleteId,
  athleteName, raceName, raceDate, zone, bizNumber: (omit bib — box the PII) }`.
  Correction: the item shape is `{ disputeId, auctionId, raisedByBidderId, reason,
  status, createdAt, athleteId, athleteName, raceName, raceDate, zone, outcome,
  wonBidAmountCents (number, plain cents — staff-facing audit, same as it appears in
  the escrow ledger) }`. No bidder email in the queue (D-S3). `reason` is included
  because staff triage without it is blind; contractor exfiltration of the queue is
  bounded by staff auth itself.

### 5.3 Staff detail response (for `GET /staff/disputes/:disputeId`)

```json
{
  "dispute": {
    "id": "dispute_…", "auctionId": "auction_…", "status": "OPEN",
    "reason": "…", "resolutionNotes": null,
    "createdAt": "…", "resolvedAt": null
  },
  "auction": { "id": "…", "zone": "LEFT_PEC", "outcome": "DISPUTED",
               "status": "CLOSED", "proofDeadlineAt": "…", "wonBidAmountCents": 15000 },
  "athlete": { "id": "…", "name": "…" },
  "bidder": { "id": "…", "email": "…" },
  "proof": { "mediaKey": "…", "mediaKind": "PHOTO", "contentType": "image/jpeg",
             "reviewStatus": "APPROVED", "submittedAt": "…",
             "reviewedBy": "…", "reviewedAt": "…" } | null,
  "escrow": { "stripePaymentIntentId": "pi_…", "capturedAmountCents": 15000 }
}
```

- `proof` is `null` when the auction has no `SponsorshipProof` row yet (an
  `AWAITING_PROOF` auction disputed before submit — the most common case: bidder
  paid, athlete never submitted, bidder escalates to a human instead of waiting for
  HYR-15 expiry).
- To view the media, the staff client calls
  `GET /staff/proofs/:auctionId/media-url` with the `auctionId` from this response
  (D-A3). It works for `APPROVED`/`REJECTED`/no-proof exactly as HYR-28 specifies
  (404 `proof_not_found` when there is no row).
- Raw `cuid` strings in JSON (Prisma-mapped); branded ids are the in-code types behind
  them, never leaked as brands (same convention as existing staff responses).

### 5.4 DTOs

- `BidderDisputeParamsDto` — `:auctionId` (`@Transform` → `auctionId()`), mirroring
  `AuctionBidParamsDto` / `AuctionIdParamsDto`. New file; there is no existing
  bidder params DTO to reuse (the bids one lives under `src/bids/dto/` and belongs
  there). The staff routes need a `DisputeIdParamsDto` (`disputeId()` constructor) —
  added in the same slice as the staff controllers.
- `RaiseDisputeDto` — `{ reason }` (trim transform, `@IsString() @Length(1, 1000)`),
  mirroring `RejectProofDto`'s reason handling.
- `ResolveDisputeDto` — `{ resolutionNotes? }` (`@IsOptional()`, trim transform,
  `@Length(1, 1000)` when present; blank → `null` in the usecase, not the DTO, so
  the DTO stays a pure validation shape). Name follows `RejectProofDto`, not the
  IC row (`resolutionNotes` is the Prisma field name; the DTO mirrors the proof
  pair's `reason` only in shape).
- All DTOs live in `src/disputes/dto/` (no cross-module import of `src/proofs/dto/`
  or `src/bids/dto/` — direct file imports of `src/common` constructors only).

## 6. Architecture

```
BidderDisputeController
  -> DisputeService.raise
    -> RaiseDisputeUsecase (bidder verify, eligibility, reason, Stripe? no)
      -> RaiseDisputeUsecaseDb (snapshot read, CAS transaction)

StaffDisputeController
  -> DisputeService.listAwaitingArbitration / getDetail / claim   (thin)
    -> DisputeDb (queue list, detail select, claim updateMany)
  -> DisputeService.resolve
    -> ResolveDisputeUsecase (context load, amount assert, Stripe refund [refund only], miss diagnosis)
      -> ResolveDisputeUsecaseDb (refund tx / uphold tx, state reads)

StripeGateway.createRefund (NEW) -> StripeAdapter (stripe.refunds.create)
DisputeService.hasOpenDispute  -- kept, consumed by both usecases' pre-flight checks
```

Module wiring (no new Nest module for usecases beyond their own, following the
`ReviewProofModule` precedent):

- `DisputesModule` gains both controllers, imports `BiddersModule` (token service +
  bidder db? — no: `RaiseDisputeUsecase` needs `BidderTokenService` and a bidder
  lookup; following `PlaceBidModule`, import `BidderTokenModule` for the token
  service and read the bidder through the usecase db (`PlaceBidUsecaseDb.findBidder`
  precedent: a narrow select on `bidder`, not `BidderDb`), imports `StripeModule`
  for the refund call in `ResolveDisputeUsecase`, and imports the two usecase
  modules. `DisputeService` injects `DisputeDb` + both usecases. No circularity:
  `BiddersModule` does not import `DisputesModule`, and `StripeModule` imports
  neither.
- `DisputeDb` gains `listAwaitingArbitration(limit)`, `countAwaitingArbitration()`,
  `findDetail(disputeId)`, `claim(disputeId)` (returns count). `findOpenForAuction`
  stays unchanged.
- `RaiseDisputeUsecaseDb`:
  - `findRaiseContext(auctionId)` — one `findUnique` select: `outcome`, `status`,
    `bids where status = 'WON' select { id, bidderId, amountCents,
    escrowTransactions where type = 'CAPTURED' select { stripePaymentIntentId,
    amountCents } }`, `disputes where status in [OPEN, ARBITRATION]`, plus
    `bidder` for the verifying bidder's `tokenVersion` (or a separate
    `findBidder(bidderId)` mirroring `PlaceBidUsecaseDb`). Branding happens here
    (`bidId()`, `bidderId()`, `cents()`, `stripePaymentIntentId()`), never in the
    usecase.
  - `raise(auctionId, bidderId, reason, at)` — one `$transaction`: auction
    `updateMany where id AND outcome IN (AWAITING_PROOF, PROOF_APPROVED)` set
    `DISPUTED`, then `dispute.create` (`raisedBy = bidderId`, `reason`,
    `status = OPEN`). Sentinel-throw + catch-outside pattern copied from
    `ReviewProofUsecaseDb.approve`. Returns `{ created: true } | { created: false
    }` (+ created dispute id on the happy path via the create result).
- `ResolveDisputeUsecaseDb`:
  - `findResolveContext(disputeId)` — one `findUnique` on `dispute` select:
    `status`, `auctionId`, `auction { outcome, stripeTransferId, bids where WON
    { id, amountCents, escrowTransactions where CAPTURED { stripePaymentIntentId,
    amountCents } }, sponsorshipProof { reviewStatus } }`.
  - `refund(input)` — one `$transaction`: dispute `updateMany where id AND status
    IN (OPEN, ARBITRATION)` → `RESOLVED_REFUND` + notes + `resolvedAt`; escrow
    `createMany(skipDuplicates)` (`REFUNDED`, won bid id, same PI, captured
    amount); auction `updateMany where id AND outcome = DISPUTED` → `REFUNDED`.
    Sentinel rollback when any count ≠ 1.
  - `uphold(input)` — same first step (`RESOLVED_UPHELD`), auction →
    derived outcome passed in (computed by the usecase from the context's proof
    status so the usecase owns the D-U2 rule, not the db).
- Stripe: `createRefund(input: { paymentIntentId, amountCents, idempotencyKey:
  string })` returns `Promise<void>` (no refund id is persisted anywhere —
  `EscrowTransaction` stores only the PI id; the adapter logs the returned refund id
  at `log` level). Adapter: `stripe.refunds.create({ payment_intent: piId, amount:
  amountCents }, { idempotencyKey: \`dispute-refund:${disputeId}\` })` — the key is
  built by the *usecase* and passed in, so the adapter stays key-agnostic (same
  shape as `authorizeHold` taking `attemptId`). All Stripe errors go through the
  existing `toDomainError` mapping (`StripeRejectedError` → 422, `…Unavailable…` /
  `…Misconfigured…` → 502). No refund-id brand needed (nothing persists it).
- Branded types: add `DisputeId` + `disputeId(value)` to `src/common/ids.ts`
  (`dispute_id_invalid` code) in the first slice. `Cents`/`BidId`/`BidderId`/
  `AuctionId`/`StripePaymentIntentId` reuse existing constructors. `raisedBy`
  (a `String` column, not a branded scalar in the schema) carries a `BidderId`
  value — the one place a brand crosses into an unbranded column, documented here
  so a reader doesn't "fix" it into a prefix scheme.
- TS style (project rules): explicit return types on every method (including
  `Promise<void>`), no single-letter vars, braced `if` with a preceding blank line,
  `x != null` / `Boolean(x)` instead of `!!`, `readonly` constructor properties,
  no barrel files, no comments beyond the two permitted kinds (the `raisedBy`
  and refund-ordering whys earn one line each).

## 7. State machines

**`DisputeStatus`**

```
(undefined) --raise--> OPEN --claim--> ARBITRATION
                       |                    |
                       +------resolve-------+--refund--> RESOLVED_REFUND (terminal)
                       |                    +--uphold--> RESOLVED_UPHELD (terminal)
```

- Resolve from `OPEN` directly is allowed (claim is a signal, not a gate, D-A2).
- Claiming an `ARBITRATION` dispute is a no-op success (idempotent claim).
- Claiming/resolving a terminal dispute is `409 dispute_already_resolved`.
- No transitions out of `RESOLVED_*`, ever — there is no reopen. A bidder unhappy
  with an uphold raises a *new* dispute (the restored outcome is eligible again);
  the old row stays as history.

**`AuctionOutcome` (this ticket's edges only)**

```
AWAITING_PROOF  --raise--> DISPUTED --refund--> REFUNDED (terminal)
PROOF_APPROVED  --raise--> DISPUTED --uphold--> PROOF_APPROVED   (proof APPROVED)
                                     \<--> AWAITING_PROOF   (proof PENDING/REJECTED/none)
```

- `Auction.status` is never touched (stays `CLOSED`) — core spec 5.6's commitment.
- Money-flow interactions after the flip (all by existing CAS, no code changes
  needed in those flows):
  - **HYR-28 review** on a disputed auction fails `proof_not_awaiting`; upholding
    back to `AWAITING_PROOF` with a `PENDING` proof re-enables review, and upholding
    to `PROOF_APPROVED` with an `APPROVED` proof keeps it payout-due.
  - **HYR-14 payout** (`findDue`/`claim`/`markCompleted` all CAS on
    `PROOF_APPROVED`) can never select a `DISPUTED` or `REFUNDED` auction; an uphold
    to `PROOF_APPROVED` returns it to the payout batch on the next tick, with
    `commissionCents` still null (never set pre-payout).
  - **HYR-15 expiry** (`findExpirable` selects `AWAITING_PROOF`) can never select a
    disputed auction; raising before expiry wins, expiring before raising makes the
    raise fail `dispute_not_eligible` (auction already `REFUNDED`), which is the
    correct outcome for an auto-refunded auction.
  - **Bidder resubmission / athlete proof upload** on a disputed auction is
    impossible for the same CAS reason (`submit-proof` requires `AWAITING_PROOF`).

## 8. Error and concurrency cases

| Case | Behavior |
|---|---|
| Bidder raised twice concurrently | Both pre-flight-read eligible; only one raise transaction's auction-`updateMany` matches (second sees `DISPUTED`, 0 rows, rolls back). Loser gets `409 dispute_not_eligible` (or `dispute_already_open` if the pre-flight read is post-commit). Exactly one `Dispute` row is created. |
| Losing/outbid bidder raises | `WON` bid's `bidderId` ≠ verified bidder → `404 auction_not_found` (no existence leak; mirrors submit-proof's not-own → `auction_not_found`). |
| Bidder with no captured money raises (auction `PAYMENT_PENDING`) | Outcome not eligible → `409 dispute_not_eligible`. |
| Reason exactly whitespace | DTO length check → `400 validation_failed`; if it bypasses the DTO (defensive), usecase trims → `400 reason_required`. |
| Two staff refund the same dispute concurrently | Both load context, both call Stripe `createRefund` with the **same** idempotency key `dispute-refund:<disputeId>` → Stripe dedupes to one refund. Both enter the refund transaction; one matches (count 1), the other rolls back (dispute no longer actionable) → loser gets `409 dispute_already_resolved`. One refund, one `REFUNDED` row, one terminal flip. |
| Staff refunds while payout tick claims the same auction | Dispute flips first → payout `markCompleted` CAS fails (`already_completed` path — pre-existing orphan-transfer risk noted in section 8 of HYR-14's terms; HYR-19 narrows the window but does not redesign payout). Payout flips first is impossible: payout only selects `PROOF_APPROVED`, and a `DISPUTED` auction is never selected. A dispute raised against an auction mid-payout-tick (transfer created, `markCompleted` not yet run) is eligible (`PROOF_APPROVED` still) and flips to `DISPUTED`; the payout's `markCompleted` then misses and the transfer is orphaned — that orphan path already exists in HYR-14 (double-submit payment reuse) and resolving it is a payout-ticket concern, noted here so a reader does not file it against this ticket. |
| Stripe refund succeeds, refund transaction rolls back (lost the race) | Funds refunded once (idempotency), DB stays as the winner wrote it, loser sees `409`. The bidder is made whole exactly once regardless of who "lost". This is the accepted cost of Stripe-before-DB ordering; the reverse ordering (DB-then-Stripe) can strand a `REFUNDED` ledger row with no money moved, which is worse. |
| Stripe refund fails (network, 5xx, misconfigured key) | `StripeUnavailableError`/`StripeMisconfiguredError` propagate (502), **no** DB write, dispute stays actionable, staff retries. The refund is never half-applied. |
| Stripe refund rejected (422 `StripeRejectedError`, e.g. charge already refunded outside the system) | Propagates as 422, no DB write. Staff sees the dispute still actionable so the refund can be resolved manually in the Stripe dashboard; the ledger stays honest (no fake `REFUNDED` row). |
| Captured amount ≠ won-bid amount at resolve time | Data anomaly (also payout's defer case). Error-log both amounts, throw no domain error from the usecase — return a sentinel that the controller maps to `409 dispute_already_resolved`? No: throw `InvalidValueError('captured_amount_mismatch')` (400). Never refund a mismatched amount. Same assertion as payout, same log-only severity. |
| Resolve context missing the `CAPTURED` row | Log `error` with dispute + auction ids, throw `InvalidValueError('captured_amount_mismatch')` as above. Do not fabricate a PI id. |
| `stripeTransferId != null` at refund time | Impossible under D-R1 (no transfer pre-payout), but if it appears (data drift or the payout race above), log `error` and refuse: `409 dispute_already_resolved`-style refusal is wrong; use `ConflictError('dispute_refund_blocked')` (409) and leave the dispute actionable for a human. Documented so a future reader adds crew: this is the hook a COMPLETED-dispute design would hang off. |
| Staff claims an already-resolved dispute | `409 dispute_already_resolved` (not a silent success: claiming a terminal case means a stale client). |
| Staff resolves a dispute whose auction was re-disputed (new `OPEN` row) | Resolve acts on the addressed `disputeId`, whose status is terminal → `409 dispute_already_resolved`. The new dispute is a separate queue item. |
| Detail for a dispute whose auction was since upheld/refunded | Returns the tombstone state normally (dispute `RESOLVED_*`, auction restored). No 404. |

## 9. Security

- **Bidder identity**: the only bidder endpoint authenticates the *winning* bidder
  and never returns athlete, staff, or other-bidder data. Response body is
  `{ disputeId, auctionId, status }`. Non-winner probes get `404 auction_not_found`,
  so the endpoint leaks nothing about auctions the caller did not win (same rule as
  athlete proof submit).
- **Staff identity**: all staff routes sit behind `StaffGuard`; `401 invalid_token`
  on missing/expired/inactive-staff tokens is inherited, not reimplemented. No
  `@CurrentStaffId()` is even read by these endpoints today (no audit columns are
  written) — the guard still guarantees the caller is active staff.
- **PII in staff responses**: bidder email appears **only** in the single-dispute
  detail (staff-only, `no-store`), never in the queue (D-S3). Athlete name appears
  in queue + detail (staff need it to judge, same as HYR-28). Bidder email never
  appears in any bidder-facing or queue response. Dispute `reason` text is verbatim
  user input: it is staff-facing only and must not be echoed into logs (log the
  dispute/auction ids, never the reason).
- **Money integrity**: the refund amount is always the ledger's captured amount
  (never a client-supplied number — there is no amount field in any request body),
  so a caller cannot turn arbitration into an arbitrary payout primitive. The
  Stripe idempotency key is derived from the dispute id, not from user input.
- **Abuse**: raise is throttled (10/min, per bidder-token/IP as the throttler
  resolves). Serial re-raising after upholds is permitted (D-R1) but each raise
  requires the winning-bidder credential; staff-side abuse is bounded by staff auth
  and the audit row itself (every resolve is a persisted `Dispute` row with
  `resolvedAt`).

## 10. Open questions (flagged OPEN — need a user nod before build)

1. **COMPLETED disputes (Q1, the big one).** Should a bidder be able to dispute after
   the athlete has been paid? The planner recommends **no** for MVP (D-R1) — transfer
   reversal is a separate design (compensating transfer vs. Stripe `transfers.reverse`
   semantics, platform-balance coverage, notification choreography) that does not fit
   in an 800-line slice. If the user says disputes must work post-payout, HYR-19
   grows by roughly one slice (gateway `reverseTransfer` + ledger `clawback` row or
   reversal record) and D-M3's transaction gains a transfer step. **The planner's
   assumption: disputes are pre-payout only, and a bidder's remedy window is
   `AWAITING_PROOF`/`PROOF_APPROVED`. User nod required.**
2. **Claim attribution (Q2).** `Dispute` has no `claimedBy` column, so claims are
   anonymous (log-only). Recommend anonymous for MVP (zero schema change); a
   `claimed_by` column + staff FK-free string (same pattern as `SponsorshipProof.reviewedBy`)
   is a one-column follow-up if the staff team wants handoff accountability.
3. **Bidder status reads (Q3).** After raising, the bidder has no API to learn the
   outcome (no `GET` endpoint, no notifications). Recommend: raise returns `201`
   with the dispute id now; add `GET /auctions/:auctionId/disputes/mine` +
   notification kinds in the follow-up ticket. If the user wants a status endpoint
   in this ticket, it is ~80 lines (one db read + one controller method) and folds
   into slice S2 (see plan).
4. **Reason taxonomy (Q4).** Free text (1–1000) for MVP; structured categories are
   parked. If staff reporting on dispute causes matters at launch, a
   `reasonCode` enum column is a separate migration.
5. **Queue index (Q5).** The list query (`status IN (OPEN, ARBITRATION) ORDER BY
   createdAt`) cannot use the existing `(auctionId, status)` index efficiently.
   Volume is bounded (only paid auctions with a winner can be disputed), so the
   planner recommends shipping without a new index and adding
   `@@index([status, createdAt])` + migration as a follow-up if the queue ever
   exceeds a few thousand rows. Nod if the user prefers the index in this ticket.

## Amendment 2026-12-06 (review must-fix)

| Case | Behavior |
|---|---|
| Opposite decisions race (refund vs uphold on the same dispute) | Uphold is fenced: `hasRefunded` ledger pre-check + `StripeGateway.hasRefund` read before the tx + in-tx `REFUNDED`-row re-check; any hit throws `409 dispute_refund_blocked`. Uphold never restores `PROOF_APPROVED`/`AWAITING_PROOF` on refunded funds. Residual: the Stripe read is eventually consistent and a dashboard refund created after it slips through; the in-tx check only sees ledger rows. Stripe-before-DB ordering for the same-decision refund race (D-M1) is unchanged. |

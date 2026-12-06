# HYR-15 Proof expiry, auto-refund, reminders, grace and strike policy — Design

Date: 2026-12-06
Ticket: HYR-15 "Proof expiry, auto-refund, reminders, grace after late rejection, strike policy, FORFEITED_FEE handling". The ticket has no description; scope is HYR-13 spec section 9 follow-up 3 plus this design. Milestone M3 Proof & Payout.
Depends on: HYR-12 (`AWAITING_PROOF` = money captured, `proofDeadlineAt = raceDate + 48h`), HYR-13 (`findExpirable` selection rule, submit flow, `proof_deadline_passed` guard), HYR-28 (staff reject, owns `PROOF_APPROVED`), HYR-14 (`PayoutAuctionsUsecase` per-tick phase, `Notifier` + Resend, `WEB_BASE_URL`). Blocks: HYR-19 (disputes read `FORFEITED_FEE` as terminal), HYR-25 (alerts on deferred expiry).
Status: planner judgment, no user confirmation (no user reachable). Judgment calls to confirm before build are listed in section 9.

## 1. Context (what already exists)

- `AuctionOutcome` already has `REFUNDED` and `FORFEITED_FEE`; `EscrowTransactionType` already has `REFUNDED`. `Auction` has `processingFeeCents` (nullable, never written; HYR-14 spec: reserved exclusively for `FORFEITED_FEE`) and `commissionCents` (set by payout, mutually exclusive with `processingFeeCents` per core spec section 5.5).
- Core spec: "non-refundable processing fee kept on failed auctions"; dispute refund (`DISPUTED -> REFUNDED`) is a full refund of the captured amount (`docs/specs/2026-09-28-core-data-model-design.md` sections 5.5-5.6). `REFUNDED` therefore already means "full refund returned". The retained-fee path is `FORFEITED_FEE`.
- `SponsorshipProofDb.findExpirable(now, after, take)` exists (HYR-13 section 3 P7) with no caller: `outcome AWAITING_PROOF AND proofDeadlineAt <= now AND (no proof OR REJECTED)`, `id asc`, `gt` paging. `PENDING` is never expired.
- Scheduler: `AuctionSchedulerTask` `@Interval(60_000)` -> `AuctionService.runLifecycleTick`, four concurrent guarded branches (`materialize -> open`, `close -> settle`, `resolve`, `payout`). `processInBatches` (`BATCH_SIZE = 100`) pages every phase. Settle/payout use claim-cursor + 5-min lease (`staleBefore`) + CAS terminal write; Stripe calls happen outside any transaction with deterministic idempotency keys.
- `StripeGateway` has no refund method; `strip@23.1.0` `Refunds` resource (`create`, `list`) exists (verified in `node_modules/stripe/esm/resources/Refunds.d.ts`: "You can optionally refund only part of a charge... once entirely refunded, a charge can't be refunded again"). `EscrowTransactionService` has only `hasActiveAuthorization` + `releaseHold`.
- `Notifier` + `LoggingNotifierAdapter`/`ResendNotifierAdapter` (HYR-68/HYR-14, `WEB_BASE_URL` env). `NotificationKind`: settlement_*, athlete_email_verification, athlete_signup_duplicate_notice, payout_sent_athlete. No proof kinds. `SettlementNotifier`/`PayoutNotifier` pattern: post-commit, failure-isolated, never rejects.
- `Strike` model (`athleteId`, `reason` free string, `triggeringAuctionId` nullable, `excludedFromCount` reserved unused). `TrustService` only reads (`getActiveStrikeCount` counts active strikes; `Athlete.strikeCount` is a derived rollup, never hand-written). No strike reason, write method, or trust-score rule exists yet.
- Submit (`SubmitProofUsecase.assertEligible`) rejects when `now > proofDeadlineAt` with `proof_deadline_passed`, including for `REJECTED` proofs. Staff reject (`ReviewProofUsecaseDb.reject`) only sets proof `REJECTED` + reason; it never touches `proofDeadlineAt`, so a proof rejected after the deadline is already expirable and the athlete never gets a chance to fix it.
- Athlete web `/account/proofs` lists only `AWAITING_PROOF`/`PROOF_APPROVED` (`listOwnAwaiting`); an expired auction would silently vanish.

## 2. Goals and non-goals

Goals
- Every `AWAITING_PROOF` auction past its (possibly extended) deadline with no accepted path is returned to the bidder with the platform's non-refundable processing fee retained, recorded as `FORFEITED_FEE` + `processingFeeCents` + one `REFUNDED` escrow row + one `Strike`.
- Athlete gets one reminder 12h before the deadline; bidder and athlete get refund emails after expiry.
- Athlete whose proof is rejected after the deadline gets a grace window to resubmit.
- Web shows the expired/refunded state instead of dropping the row.

Non-goals
- Disputes, arbitration, dispute refunds (HYR-19). `REFUNDED` outcome stays reserved for dispute resolution.
- Refunding `PROOF_APPROVED` or `COMPLETED` auctions (payout owns those; disjoint outcome).
- Changing the 48h deadline formula, adding a second reminder, or auto-approving `PENDING` proofs.
- Banning athletes or changing `trustScore` (no threshold/rule exists; strike is recorded, nothing else follows from it here).
- HTML email templates, bounce handling, outbox (HYR-68 follow-up).

## 3. Decisions

| # | Question | Decision |
|---|---|---|
| E1 | Expiry job placement | New `ExpireProofsUsecase` as a fifth concurrent guarded branch in `AuctionService.runLifecycleTick` (no new `@Interval`). Same 60s tick as settle/payout. Reminders run first, then expiry, inside the same `execute`. Rejected: separate interval (no different cadence needed, one more scheduler surface). |
| E2 | `FORFEITED_FEE` vs `REFUNDED` | Expiry ends in `FORFEITED_FEE` (partial refund, fee retained). `REFUNDED` stays reserved for disputes (HYR-19 full refund, core spec section 5.6). `commissionCents` stays null on expiry (mutually exclusive per core spec). |
| E3 | Refund amount (processing fee) | `fee = min(gross, round(2.9% * gross) + 30c)` (Stripe standard rate as policy, helper `computeProcessingFee` in `src/auctions/processing-fee.ts` mirroring `commission.ts`). `refundCents = gross - fee`; `processingFeeCents = fee`. Stored in the same commit. Product/legal must confirm the fee is a policy amount, not a Stripe passthrough (section 9). Rejected: actual Stripe fee (needs charge + balance-transaction retrieval on the refund path for marginal accuracy); rejected: full refund (contradicts "fee retained"). |
| E4 | Stripe refund call | New gateway method `refundPaymentIntent(input): Promise<RefundOutcome>` where `RefundOutcome = { outcome: 'refunded' } \| { outcome: 'already_refunded' } \| { outcome: 'refund_not_ready'; reason: string }`. Adapter: `refunds.create({ payment_intent, amount: refundCents, metadata }, { idempotencyKey: 'trial-refund:<pi>' })`; on `attempt > 1` first `refunds.list({ payment_intent })` and treat any succeeded refund as `already_refunded`. Only adapter imports `stripe`. |
| E5 | Refund readiness | Only a `succeeded` refund commits `FORFEITED_FEE`. `pending`/`requires_action`/`failed`/`canceled` and any thrown error defer (lease left, 5-min backoff, no attempt cap — same as settle/payout). A refund that never lands keeps the auction `AWAITING_PROOF` and visible to HYR-25. |
| E6 | Escrow row | One `REFUNDED` row in the same transaction as the outcome flip, `amountCents = refundCents` (what actually left the platform, with `processingFeeCents` explaining the difference), `createMany skipDuplicates` on `(pi, REFUNDED)`. Core spec's "amount = captured amount" rule describes the full dispute refund and does not apply here. |
| E7 | Concurrency / lease | Add `Auction.expiryClaimedAt` + `expiryAttempts` (same shape as `settlementClaimedAt`/`payoutClaimedAt`). Claim = CAS `updateMany` (`outcome AWAITING_PROOF AND lease free`); commit = CAS on `outcome AWAITING_PROOF AND proofDeadlineAt = <loaded deadline> AND expiryClaimedAt = <claimed at>` (exact deadline in predicate so a grace extension winning the race blocks the expiry commit). Page size `BATCH_SIZE = 100`, per-auction errors isolated. |
| E8 | Reminder timing + recipient | One reminder when `proofDeadlineAt - 12h <= now < proofDeadlineAt`, auction still `AWAITING_PROOF`, proof absent or `REJECTED` (`PENDING` means the athlete already did their part — no reminder). Sent to the athlete's email (`raceEntry.athlete.email`). Kind `proof_deadline_reminder_athlete`. |
| E9 | Reminder dedup | New `Auction.proofReminderSentAt DateTime?`. The usecase claims it (`updateMany where proofReminderSentAt IS NULL`) before sending; send is failure-isolated and never rolls back (at-most-once delivery). `idempotencyKey: '<auctionId>:proof_deadline_reminder_athlete'`. |
| E10 | Refund emails | On `FORFEITED_FEE` commit, two failure-isolated sends: bidder (`proof_expired_refund_bidder`, refund amount + fee retained + reason proof expired) and athlete (`proof_expired_refund_athlete`, explanation + strike + deadline). Recipient emails come from the loaded target at the I/O boundary. Reminder links to `${WEB_BASE_URL}/account/proofs`. |
| E11 | Grace after late rejection | Staff reject extends the deadline: `ReviewProofUsecaseDb.reject` in one transaction sets proof `REJECTED` and `auction.proofDeadlineAt = max(current, reviewedAt + PROOF_REJECTION_GRACE_HOURS)`, `PROOF_REJECTION_GRACE_HOURS = 24` in `src/auctions/auction-window.ts` next to `PROOF_WINDOW_HOURS`. Submit needs no change (it checks `proofDeadlineAt`). Rejected: expiry-side skip window (submit still blocked, deadline split into two sources of truth). Per-rejection extension is uncapped (staff-gated; each cycle requires a resubmit). |
| E12 | Strike policy | On the `FORFEITED_FEE` commit (same transaction): insert `Strike { athleteId, reason: 'proof_missed_deadline', triggeringAuctionId: auctionId }`. No `trustScore` change, no auto-ban (no threshold defined). `Athlete.strikeCount` is derived from active strikes — no column write. Dedup is the commit CAS (one commit, one strike); no new unique constraint. |
| E13 | Strike vs regular expiry | Any expiry (no proof, or `REJECTED` past deadline/grace) records the strike. The strike is about a missed deadline, not the reason the proof is absent. |
| E14 | Schema | `Auction`: add `expiryClaimedAt`, `expiryAttempts`, `proofReminderSentAt`. No new enums, no new tables (all needed outcome/type values exist). Additive migration only. |
| E15 | Dead `findExpirable` | `SponsorshipProofDb.findExpirable` (and its service passthrough) is replaced by the expiry usecase db's richer `findExpirable` returning targets in one query. The proofs-db method has no caller; deleting it here keeps one owner of the selection rule. |
| E16 | Web read model | `listOwnAwaiting` widens to `AWAITING_PROOF`, `PROOF_APPROVED`, `FORFEITED_FEE` with `{ outcome, processingFeeCents, refundCents }` (from the `REFUNDED` escrow row). `/account/proofs` shows a "Refunded — $X processing fee retained" badge and no upload form for `FORFEITED_FEE`. |
| E17 | Grill step (planner, no user) | Branches stressed: crash after Stripe refund before commit (retry finds succeeded refund via list -> commit, `skipDuplicates` keeps one row); double tick claim race (CAS -> one claimant); grace extension racing expiry (exact-deadline predicate blocks commit); reminder tick downtime >12h (reminder window missed, refund email still covers the athlete); refund `pending` for days (deferred loop, HYR-25 alerts); gross < fee edge (fee caps at gross, refund 0 — refund call with amount 0 is invalid, so commit fee-only path must skip the Stripe call when `refundCents = 0`); fee > gross impossible by cap; missing `WON` bid/`CAPTURED` row on expiry target (error log + defer, never forfeit without captured money); `PENDING` past deadline (never expired, staff decision blocks the bidder's refund — known risk, section 8). |

## 4. API (backend contract)

No new HTTP endpoints. All behavior is scheduler-driven and read-model-driven:

- Existing: `GET /athlete/proofs` (`SponsorshipProofService.listOwn`) gains `FORFEITED_FEE` items with `outcome`, `processingFeeCents`, `refundCents` (E16). No new error codes.
- No bidder HTTP contract changes (refund notice is email only).
- Tick counters: `LifecycleTickResult` gains `remindersSent`, `forfeited`, `expiryDeferred`; the scheduler log line appends them (HYR-25 reads them).

## 5. Architecture

```
AuctionSchedulerTask (60s) -> AuctionService.runLifecycleTick
  concurrent guarded branches (disjoint outcomes):
    materialize -> open (PENDING, SCHEDULED/OPEN)
    close -> settle (PAYMENT_PENDING / PAYMENT_ACTION_REQUIRED)
    resolve (PAYMENT_ACTION_REQUIRED)
    payout (PROOF_APPROVED)
    expiry (AWAITING_PROOF): Remind then Expire
      ExpireProofsUsecase -> ExpireProofsUsecaseDb (only ORM file in the folder)
                         -> StripeGateway.refundPaymentIntent (adapter only file importing stripe)
                         -> ExpireNotifier -> Notifier (failure-isolated, post-commit)
```

- Services/usecases never import Prisma; the usecase db returns branded targets and owns the commit transaction (outcome CAS + `REFUNDED` row + `Strike` insert).
- Stripe orchestration lives in the usecase (settle precedent): refund outside the transaction, commit after.
- Grace: `ReviewProofUsecaseDb.reject` gains the `proofDeadlineAt` extension in the same transaction (E11); expiry then needs no grace logic.

## 6. Web (athlete)

- `ProofList.svelte`: `FORFEITED_FEE` badge ("Refunded — $X processing fee retained", from `processingFeeCents`/`refundCents`), no upload form. `proof-types.ts` gains `outcome` + refund fields on `OwnProof`.
- No other web changes (reminder and refund notices are email; there is no bidder page for refunds).
- Mobile first (same page).

## 7. Testing

- Pure helpers: `computeProcessingFee` (floor minimum band, crossover, cap at gross, `$10.00` -> fee `59c` / refund `941c`); sanity: fee < gross for realistic bids.
- Gateway adapter spec (mocked `refunds.create`/`refunds.list` + PI retrieve): request shape + idempotency key `trial-refund:<pi>`; succeeded -> refunded; list finds succeeded refund -> already_refunded; pending/requires_action -> refund_not_ready; transport/auth errors -> domain errors (mirror `captureHold` spec style).
- Expiry usecase spec (mocked db/gateway/notifier, nested `describe('when ...')` per branch): remind window open/closed, PENDING skipped, claim lost, missing winner/captured -> defer, refunded -> commit + notify + strike, already_refunded -> commit, not-ready -> defer, throw -> defer, refund 0 -> skip Stripe call, totals + paging.
- Expiry db specs (Prisma mocked) + int specs (throwaway Postgres): `findExpirable` excludes PENDING, includes no-proof + REJECTED; extended deadline not expirable; concurrent claims -> one wins; commit is idempotent (one row, one strike, one outcome flip); grace-extension race (deadline changed between load and commit -> commit returns false); `findRemindable` window + dedup claim.
- Grace: reject int spec (deadline extended to `reviewedAt + 24h` in same txn, never shortened); submit after original deadline but within grace succeeds.
- Review specs updated for the extended reject; `SponsorshipProofDb` spec drops `findExpirable`.
- Web: `ProofList` badge spec; `order-import` type checks.
- Manual QA (test mode): refund a `pm_card` charge partially, verify the bidder email, expiry of a no-proof auction end-to-end (win -> wait past deadline -> `FORFEITED_FEE` + strike).

## 8. Risks

- `PENDING` proofs are never expired (HYR-13 P7 inherited). A `PENDING` proof staff never reviews blocks the bidder's refund indefinitely. Mitigation here: none (HYR-28 queue SLA is the fix); expiry logs nothing for these. HYR-25 should alert on `AWAITING_PROOF` past deadline with `PENDING` proof.
- Fee formula is a policy choice (E3), not Stripe's actual charge fee. Stripe also returns a proportional fee on a partial refund to the platform balance; that return is platform upside and is never passed to the bidder. ToS/legal must confirm the bidder contract says "processing fee" as this fixed amount.
- `refundCents = 0` (fee caps at gross, e.g. a $0.50 bid): no Stripe call (a 0-amount refund is rejected by Stripe), commit writes `FORFEITED_FEE` + `REFUNDED` row with `amountCents 0`. Flagged in E17; needs a real edge bid to occur before it matters (floor price is $10, fee 59c, so unreachable in practice — guard exists anyway).
- A refund stuck `pending` defers every 5 minutes forever with no attempt cap (consistent with settle/payout). HYR-25 alerts on `expiryAttempts >= 3`.
- Pre-existing `REJECTED` proofs rejected before this ships have no grace extension (E11): expiry refunds them on the first tick. No prod data exists (bidding never public); dev data only.
- Grace extension is uncapped per rejection (E11): a chain of rejections could keep extending by 24h each cycle. Each cycle requires staff review + athlete resubmit; accepted until evidence shows abuse.
- No dispute on `FORFEITED_FEE` yet (HYR-19): a bidder with a legitimate proof dispute after expiry has no channel. Refund email copy says to contact support.

## 9. Decisions and follow-up tickets

Decisions (planner judgment, confirm before build)
- D1 (E2) Expiry ends in `FORFEITED_FEE`, never `REFUNDED` (reserved for HYR-19 disputes).
- D2 (E3/E6) Fee = min(gross, round(2.9% * gross) + 30c) as policy; `REFUNDED` escrow row records the refunded amount, not the gross. Needs product/legal confirm of the non-refundable fee wording in the ToS.
- D3 (E11) Grace = deadline extension on reject (+24h, never shorter), not a separate state. Staff reject writes the extension.
- D4 (E8-E10) One reminder at deadline-12h, email only. No in-app reminder, no second reminder.
- D5 (E12) Strike reason `proof_missed_deadline`, recorded only; no trust-score or ban consequence in this ticket.
- D6 (E7) Lease columns `expiryClaimedAt`/`expiryAttempts` + `proofReminderSentAt` on `Auction`; no new scheduler interval.

Follow-ups
1. HYR-19: disputes on any outcome incl. `FORFEITED_FEE`; `REFUNDED` full-refund path from `DISPUTED`.
2. HYR-25: alerts on `expiryAttempts >= 3`, `AWAITING_PROOF` past deadline with `PENDING` proof (refund blocked), `FORFEITED_FEE` count, refund-deferred log lines. Named in this spec; owned there.
3. New ticket: staff-review SLA/escalation for `PENDING` proofs approaching the deadline (refund-blocking, section 8).
4. New ticket: `FORFEITED_FEE` bidder self-service view (web) if refund disputes rise.
5. New ticket: HTML email templates + copy review for the three new kinds (HYR-68 follow-up).
6. Cleanup: confirm no remaining callers of `EscrowTransactionService.hasActiveAuthorization` (HYR-11/12 follow-up) — untouched here.

## 10. Size and slicing

Estimates include tests and migration. Hard cap 800 lines per PR.

| Slice | Layer / actor | Depends on | Est. lines |
|---|---|---|---|
| S0 docs | docs | none | spec + plan only |
| S1 schema + fee + expiry db | schema, auctions db | S0 | 550 |
| S2 stripe refund | backend stripe | S0 (parallel with S1) | 380 |
| S3 grace + dead-code removal | backend proofs | S0 (parallel with S1/S2) | 180 |
| S4 expiry usecase + wiring | backend auctions | S1, S2, S3 | 700 |
| S5 athlete web | web, athlete | S1 | 250 |

Total about 2,060 lines in 5 code PRs plus the docs PR, stacked S1 -> S4 with S2/S3 parallel after S0. Backend (S1-S4) and web (S5) are independent once the S1 read-model contract (`listOwnAwaiting` gain + reminder/expire tick) is fixed: web can start against the contract with a stubbed API as soon as S1 merges, and wire to the real endpoints after S1. Nothing over 800 lines; no ticket split needed.


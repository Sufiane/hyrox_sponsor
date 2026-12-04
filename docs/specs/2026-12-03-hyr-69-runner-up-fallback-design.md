# HYR-69: Runner-up fallback when the winning payment fails - Design Spec

Status: draft. Every decision marked "recommended" awaits user confirmation (section 9). Builds on HYR-12 (settlement, `docs/specs/2026-12-01-hyr-12-auction-close-capture-design.md`, option S3 b) and HYR-68 (notifier port and settlement messages). Stacked on the HYR-68 PR stack.

## 1. Problem

`PAYMENT_FAILED` is terminal (HYR-12 S3 a). When the winner's card is declined, unusable, missing, or the hold expired and the fresh charge fails, the athlete loses the sale even if the next bidder would have paid.

HYR-12 deferred the fallback because of four problems:

1. The runner-up's hold was released when they were outbid, so charging them is a fresh `off_session` charge for a bid they think they lost.
2. Consent: what did the runner-up agree to, and where is it recorded.
3. Ordering and chains: who is next, what if the runner-up also declines.
4. Bid statuses: `WON` / `LOST` semantics.

## 2. Scope

In:

- Choose the next eligible bidder when the current payer fails and charge them for their own bid.
- Chain up to a fixed cap, then terminal `PAYMENT_FAILED`.
- A consent mechanism that makes the fallback charge defensible, recorded per bid.
- `BidStatus.PAYMENT_FAILED`, an "exactly one `WON` bid" invariant, notification copy for the fallback paths.
- Terms of Service wording and version bump.

Out (own tickets, section 10):

- Bid-form consent checkbox in the web app (no bid UI exists yet; only `/dev/card`).
- Pre-charge second-chance offer (runner-up confirms by link before being charged).
- SCA / 3DS recovery, soft-decline retry schedule, Transfer / commission / refund (HYR-14), real email provider.
- Lawyer review of the copy (same stance as HYR-23: placeholder copy).

## 3. Findings from the code

- Close (`close-auctions.usecase.db.ts`): one transaction sets the `LEADING` bid `WON`, every `OUTBID` bid `LOST`, auction `PAYMENT_PENDING`. `WITHDRAWN` bids are untouched.
- Settle (`settle-auctions.usecase.ts`): `loadSettlement` reads `WON` and `LOST` bids. The winner is the single `WON` bid; `LOST` bids with an `AUTHORIZED` latest escrow row are `staleHolds` and are voided at settle start. The winner's `collect()` tries `captureHold`, then `chargeSavedCard` (`close-charge:<bidId>` idempotency key, `off_session`, `confirm`). Declined / unusable / no card produces `fail()` -> `markPaymentFailed` (FAILED escrow row if a PI exists, CAS `PAYMENT_PENDING -> PAYMENT_FAILED`). Transient Stripe errors throw and are retried next tick, never `PAYMENT_FAILED`.
- The settle loop is lease based (`settlementClaimedAt`, 5 min) and re-selects `CLOSED + PAYMENT_PENDING` every tick (60 s). A state machine that keeps the auction in `PAYMENT_PENDING` is retried for free by the existing loop.
- Place bid (`place-bid.usecase.ts`): demotes the leader to `OUTBID` and releases its hold (`releasePrevious`); a bidder cannot outbid themselves (`self_bid_not_allowed`), but one bidder can hold several bids on an auction (A, B, A). Amounts strictly increase with time, so ordering by amount equals ordering by placement.
- No consumer of `WON` exists beyond settle and the notification context (`loadNotificationContext` reads the single `WON` bid). HYR-13 (proof) and HYR-14 (payout) will read it, so "exactly one `WON` bid = the payer of record" must stay true.
- Consent today: `Bidder` has no ToS fields (guests never accept the ToS). HYR-23 records `tosAcceptedAt` / `tosVersion` for athletes at signup only. The card is saved with a SetupIntent `usage: 'off_session'` (HYR-58), which is the card-network mandate for charging later, but says nothing about charging a bid the bidder was told they lost. The Terms "Bids" section says only "A bid is a binding offer ... The winning bidder must pay."
- `chargeSavedCard` is keyed per bid, so a runner-up charge never collides with the failed winner's key.
- `currentLeadingBidId` is a unique FK on `Auction` that points at the leader at close; nothing reads it after close.
- HYR-68 notification context loads the `WON` bid. After a terminal failure under the new rules there is no `WON` bid, so the notifier must be given the bid id explicitly (finding that forces a HYR-68 contract tweak).
- HYR-68 idempotency key is `<auctionId>:<kind>`. With a chain, the same kind can be sent to different bidders for one auction, so the key must include the bid id.

## 4. Decisions

### F1. Consent: how the runner-up agrees to be charged (needs user answer)

| Option | What it is | For | Against |
|---|---|---|---|
| A (recommended): per-bid consent recorded at bid time, default off | `POST /auctions/:id/bids` takes an optional `fallbackTosVersion` (the ToS version shown next to the bid). Valid and current -> `Bid.fallbackConsentVersion` stored. Only bids with it are eligible as runner-up. Bid timestamp is `placedAt`. | Defensible evidence for a dispute (version + time + bid). Safe default: bids without it never fall back, so shipping the backend before the UI changes nothing. Mirrors HYR-23 D2 (client sends the version it showed, server checks it is current). | One column, one DTO field. No fallback revenue until the web bid form sends it (follow-up ticket). Existing bids are never eligible (no backfill). |
| B: ToS wording only | Add a clause to the Terms; treat any `LOST` bid as eligible. | Zero schema. | Guest bidders never accept the ToS, so there is no contract to point at. Highest chargeback / "I lost, why was I charged" risk. Not recommended. |
| C: second-chance offer | Email the runner-up, charge only after they confirm via link. | Strongest consent. | Needs a confirm endpoint, bidder-token or signed-link flow, a deadline and a new state; delays the athlete. Own ticket if A proves insufficient. |

Recommendation: A, with the Terms "Bids" section extended (F2) and C as a follow-up if legal asks. Pushback on the ticket framing: "ToS wording" alone is not enough because bidders have no ToS acceptance; consent has to be captured with the bid.

### F2. Terms wording and version

Extend the Bids section in `web/src/lib/legal/terms.ts` with a placeholder paragraph: a bid stays binding until the auction is settled; if the winner's payment fails the athlete's spot may be awarded to the next highest bidder who agreed to this clause, who is then charged the amount of their own bid on their saved card. Bump `TOS_VERSION` (shared) and `CURRENT_TOS_VERSION` (backend, contract spec guards divergence). No forced re-acceptance of existing athletes (HYR-23 non-goal). Copy is placeholder pending legal review, as in HYR-23.

### F3. Notification: after the charge, no pre-charge window (recommended)

The runner-up is told after the charge (receipt that explains it is a fallback and why). No waiting window: the race is days away, the athlete must know quickly, and consent was given at bid time (F1 A). The failed winner gets the existing failure message, adjusted so it does not promise the spot is dead. The athlete hears nothing on a handover (the outcome is not final), then the existing "paid" message when the runner-up pays, or the existing "not sold" message when the chain is exhausted.

### F4. Ordering and chain

Next candidate = the `LOST` bid with the highest `amountCents` such that:

- `fallbackConsentVersion` is not null.
- Its bidder's most recent bid on this auction also carries `fallbackConsentVersion` (consent follows the latest bid, so a later unconsented raise withdraws it).
- Its bidder has a saved card (customer id and default payment method).
- Its bidder has no bid on this auction already in `PAYMENT_FAILED` (one bidder is tried once, so an A, B, A auction never re-charges A).

Tie-break `placedAt` ascending, then `id`. The runner-up pays their own bid amount (first-price rules, as for the winner), never the failed winner's. No minimum ratio versus the failed bid: every bid is already at or above the floor.

Cap: at most 3 payer attempts per auction (winner plus 2 runner-ups), a code constant (`MAX_PAYER_ATTEMPTS = 3`), not env. Beyond that the auction goes terminal `PAYMENT_FAILED`. No fallback once the race has started (`raceDate <= now`).

### F5. Chain mechanics: stay in `PAYMENT_PENDING`, hand over transactionally (recommended)

On a payer failure the usecase asks the db for a candidate (read), applies the cap and race guard, then runs one transaction `handOver`:

1. CAS: auction still `PAYMENT_PENDING` and the failed bid still `WON`.
2. Insert the `FAILED` escrow row when a failed PI exists.
3. Failed bid `WON -> PAYMENT_FAILED`.
4. Candidate `LOST -> WON`.
5. Auction stays `PAYMENT_PENDING`, `settlementClaimedAt = null`, `settlementAttempts = 0`.

The next tick picks the auction up as an ordinary `PAYMENT_PENDING` auction whose `WON` bid is the runner-up: same claim, same `collect()`, same failure handling. No second code path for charging. A crash after the transaction is recovered by the existing loop. No candidate (or cap or race guard hit) goes to the existing terminal `markPaymentFailed`, extended to flip the failed bid to `PAYMENT_FAILED`.

Rejected: charging the runner-up in the same call (long chain under one lease, two Stripe calls per claim, harder idempotency), and an attempts table (a bid status already encodes the history).

### F6. Bid statuses (needs user answer, behaviour change vs HYR-12 S3 a)

- New `BidStatus.PAYMENT_FAILED`: this bid won or was promoted and its payment could not be collected.
- Invariant: an auction has at most one `WON` bid at any time (enforced by a partial unique index, `WHERE status = 'WON'`). `WON` means "the current payer of record".
- Terminal exhaustion: the last failed bid is `PAYMENT_FAILED`, no `WON` bid, auction `PAYMENT_FAILED`. HYR-12 S3 a said the winning bid stays `WON`; that is changed on purpose so `WON` always means "money collected or being collected".
- Skipped or ineligible bids stay `LOST`. A promoted bid that pays stays `WON` (`AWAITING_PROOF` onward).

Alternative: leave the failed bid `WON` and track the chain elsewhere. Rejected: two `WON` bids on one auction break every downstream "find the winner" query.

### F7. Data model

- `BidStatus` gains `PAYMENT_FAILED`.
- `Bid.fallbackConsentVersion String?` (`fallback_consent_version`).
- Partial unique index on `bids(auction_id) WHERE status = 'WON'`, hand-written in the migration (Prisma cannot express it).
- `currentLeadingBidId` is left as "leader at close" (no consumer; avoids touching a unique FK).
- No backfill: bids placed before the migration have null consent and are never eligible (HYR-12 S7 stance).

### F8. Notification contract changes (HYR-68)

- `SettlementNotifier.notify(auctionId, bidId, outcome)`: the context loads the given bid (not "the `WON` bid"), because after exhaustion no bid is `WON`.
- New kinds: `settlement_fallback_paid_bidder` (runner-up receipt explaining the fallback), `settlement_fallback_failed_bidder` (runner-up charge failed, nothing taken, no action). The athlete reuses the existing paid / failed kinds. A handover itself sends only `settlement_failed_bidder` to the failed payer.
- Idempotency key becomes `<auctionId>:<bidId>:<kind>`.
- A message variant is chosen by `attempt` (is this bid a fallback) in the context, not by a new outcome value.

### F9. Failure classes

| Situation | Behaviour |
|---|---|
| Winner declined / no card / unusable / hold expired and charge fails | Fallback attempt (F5) |
| Transient Stripe error (network, 5xx, misconfig) | Unchanged: throws, deferred, retried, never fallback |
| Runner-up declines | Same path: next candidate or terminal |
| No eligible candidate | Terminal `PAYMENT_FAILED` |
| Cap reached | Terminal `PAYMENT_FAILED`, `warn` log |
| Race already started | Terminal `PAYMENT_FAILED`, `warn` log |
| Lost CAS in `handOver` | Treated like `already_settled`: `warn`, no notification |
| Failed bid has a live hold that cannot be voided | Existing behaviour (`releaseHold` error logs; the hold lapses by itself in 7 days) |

### F10. Other

- Tick log and `SettleTotals` gain `handedOver` (count of handovers) so ops can see fallback volume; HYR-25 alerts on the existing counters stay valid (`settlementAttempts` resets on handover to avoid a false `>= 3` alert).
- PII: logs carry ids only. Notification copy never reveals the failed winner's identity to the runner-up or athlete, nor the runner-up's to the athlete.
- Chargeback posture: evidence for a disputed fallback charge is `fallbackConsentVersion`, `placedAt`, the saved-card mandate, and the receipt email. Radar / card-testing: one charge per bid, keyed per bid, at most 2 extra charges per auction.
- Fraud caveat: a bidder with two emails could cover their own failed bid. Not addressed.

## 5. Approaches considered (overall)

| Option | Summary | Verdict |
|---|---|---|
| 1 (recommended) | Per-bid consent, in-place `PAYMENT_PENDING` chain, `BidStatus.PAYMENT_FAILED`, post-charge notice | Smallest correct shape; reuses the settle loop |
| 2 | Terms-only wording, any `LOST` bid eligible | No consent evidence for guests |
| 3 | Second-chance offer with confirmation link | Best consent, new endpoint, state and deadline; follow-up |
| 4 | Keep terminal and ship only the "retry decline" S3 c | Does not address the ticket |

## 6. Interfaces (shape only)

New in `SettleAuctionsUsecaseDb`:

- `findFallbackCandidate(auctionId, failedBidderIds?)`: returns `{ bidId, bidderId, amountCents } | null` per F4, plus the count of `PAYMENT_FAILED` bids (for the cap).
- `handOver({ auctionId, failedBidId, failedCharge, nextBidId }): Promise<boolean>` per F5.
- `markPaymentFailed` extended with `failedBidId` (flip `WON -> PAYMENT_FAILED` in the same transaction).

New collaborator `RunnerUpFallback` in `usecases/settle-auctions/` (injectable, no Prisma): `fallBackFrom(settlement, failedBid, failedPaymentIntentId, now): Promise<'handed_over' | 'exhausted'>`. The usecase's `fail()` delegates to it.

Place bid: `PlaceBidInput.fallbackTosVersion?: TosVersion`, `PlaceBidDto.fallbackTosVersion` optional string, `PlaceBidSession.insertLeading(bidderId, amount, fallbackConsentVersion | null)`. Mismatch -> `BadRequestException('tos_version_mismatch')` (same code as HYR-23).

## 7. Testing

- Unit (mocked db / Stripe): candidate selection inputs and cap and race guard; each failure class; `handed_over` does not notify the athlete; exhaustion notifies as today; lost CAS silent; transient error still defers.
- Db unit + integration (Postgres): `findFallbackCandidate` skips unconsented, no-card, same-bidder-as-failed (A, B, A), orders by amount; `handOver` is atomic and CAS guarded; partial unique `WON` index rejects a second `WON` bid.
- Place bid: consent stored when the version is current, rejected when stale, null when absent.
- Close-then-settle integration with a fake gateway: winner declines -> tick 2 charges the runner-up -> `AWAITING_PROOF` with CAPTURED row on the runner-up bid; both decline -> `PAYMENT_FAILED`, no `WON` bid; cap of 3; no consent -> terminal as before.
- Templates: new kinds, negative checks (no other bidder identity, no decline code), key includes bid id.
- Manual QA (test mode): `pm_card_chargeDeclinedInsufficientFunds` winner plus `pm_card_visa` runner-up.

## 8. Size and split

About 1,150 lines with tests: over the 800 cap. Five stacked slices, backend only except slice 0 (shared / web copy, public actor, about 50 lines). Detail and per-slice estimates in `docs/plans/2026-12-03-hyr-69-runner-up-fallback.md`. The web bid-form checkbox is a follow-up ticket (no bid UI exists).

## 9. Open decisions (need user answers)

- F1. Consent mechanism: A per-bid consent at bid time (recommended), B Terms only, C second-chance link.
- F2. Is placeholder ToS copy acceptable pending legal review (same as HYR-23)? Recommended yes.
- F3. Notify after the charge, no pre-charge window. Recommended yes.
- F4. Cap of 3 payer attempts and no fallback after race start; next bidder = highest consented bid from a bidder not yet tried. Recommended yes. Cap value is a product call.
- F6. `BidStatus.PAYMENT_FAILED` and the changed meaning of `WON` (departs from HYR-12 S3 a "stays `WON`"). Recommended yes.
- F7. Partial unique index on `WON` (hand-written migration). Recommended yes.
- F8. Change the HYR-68 idempotency key shape to include the bid id (nothing consumes it yet). Recommended yes.
- Q1. Should the athlete get a heads-up on a handover ("payment issue, next bidder being charged")? Recommended no, to avoid noise on an in-flight state.
- Q2. Should consent be required on every bid or only on the bidder's highest bid? Recommended every bid (simplest, per-bid evidence).
- Q3. Treat a bidder's first-ever fallback as needing re-confirmation of the saved card? Recommended no.

## 10. Follow-ups (own tickets)

1. Web bid form: consent checkbox plus `fallbackTosVersion` in the bid request (blocks all real fallback revenue; ships the pending legal copy together).
2. Legal review of the Bids clause (F2) and the two new email copies.
3. Second-chance offer with confirmation link (F1 C), only if legal or chargeback data demands it.
4. Alerting on `handedOver` volume and on `PAYMENT_FAILED` auctions with a consented but ineligible runner-up (pairs with HYR-25).
5. Soft-decline retry before fallback (HYR-12 S3 c), if decline data justifies.

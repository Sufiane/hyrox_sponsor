# HYR-57: Athlete payout-readiness gate - Design Spec

Status: PROPOSED. Every open question was resolved by planner judgment (no interactive Q&A was available). Each decision is in section 3 with its reasoning so it can be confirmed or overturned. Nothing is implemented.
Ticket: HYR-57 "decision: athlete payout-readiness gate (before auctions open vs before proof deadline)".
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-57-payout-readiness-gate-plan.md`.
Related: HYR-1 (Connect setup), HYR-8 (`docs/specs/2026-10-09-auction-scheduling-design.md`), HYR-14 (`docs/specs/2026-12-06-hyr-14-payouts-and-email-verification-design.md`), HYR-15 (`docs/specs/2026-12-06-hyr-15-proof-expiry-refund-design.md`), HYR-24 (`docs/specs/2026-12-14-hyr-24-stripe-production-review-design.md`, D3 and O3), HYR-49/55 (readiness sync), HYR-56 (Express kept), HYR-69 (runner-up fallback), HYR-25 (alerts).

## 1. Context (verified in the repo)

- `connectStatus(athlete)` (`src/connect/connect-status.ts`) derives `NOT_STARTED | INCOMPLETE | RESTRICTED | READY` from three `Athlete` columns: `stripeConnectAccountId`, `stripeConnectDetailsSubmitted`, `stripeConnectPayoutsEnabled`. `READY` means all three are set. The columns are kept fresh by the `account.updated` webhook (`ConnectService.syncReadiness`) and an hourly sweep (`ConnectReadinessTask`).
- `GET /athletes/me/connect/status` returns `{ status, requirementsDue }`. `/account/payouts` (`PayoutsPanel.svelte`) is the only place the athlete is nudged.
- Nothing gates auctions today. `MaterializeAuctionsUsecase` creates nine `SCHEDULED` rows when a bib is verified (possibly weeks early). `OpenAuctionsUsecase` flips them to `OPEN` at race day -12 (`openAt`) under a query and a compare-and-set that both require `raceEntry.verificationStatus = VERIFIED` and `athlete.isBanned = false` (`OPENABLE_ENTRY` in `open-auctions.usecase.db.ts`). `CloseAuctionsUsecase` already closes never-opened `SCHEDULED` auctions past `closeAt` as `NO_SALE` (`CLOSABLE_STATUSES = SCHEDULED, OPEN`).
- Bidding (`PlaceBidUsecase`) only checks auction status, `closeAt`, banned seller, self-bid, increment (`findBidRuleViolation`).
- Payout (HYR-14) already requires verified email, not banned, and `READY`. Otherwise the auction stays `PROOF_APPROVED`, nothing is called on Stripe, it is paid automatically within a tick once the athlete is ready, and `payout_stuck` fires after 24 h (`docs/runbooks/payment-job-alerts.md`). There is no deadline and no refund path for it: the launch checklist item E1 says "today it waits forever".
- Proof expiry (HYR-15) ends in `FORFEITED_FEE`: the bidder is refunded minus a non-refundable processing fee (about 59 cents on $10) and the athlete gets a `proof_missed_deadline` strike.
- HYR-24 (D3) recorded a provisional "no gate at open; reminders are a follow-up" and named HYR-57 as the owner of the real decision. This spec overturns that provisional note (reasoning in 3.1).

## 2. Problem

An athlete with no payout account can list zones, win bids and get paid nothing. The platform then holds money that is owed to someone it cannot pay, with no bounded resolution. The ticket asks where to stop that: before auctions open (A), or later at proof or payout time (B).

## 3. Decisions

### 3.1 Q1: Option A or B? Recommendation: gate at auction open (A), nothing earlier, nothing later

Gate only the `SCHEDULED -> OPEN` transition. An athlete who is not `READY` at `openAt` keeps `SCHEDULED` auctions. The existing open query picks them up on the first tick after they become `READY` (existing late-open behaviour, `closeAt` unchanged). If they never become ready, the existing close step ends the auction as `NO_SALE` at `closeAt`. No new state, no new job, no schema change.

Why A over B, from what the code actually does after the gate point:

| Scenario | Option A (gate at open) | Option B (gate at proof or payout) |
|---|---|---|
| Athlete never onboards | No auction opens, no bidder is ever charged, `NO_SALE`. Nobody is harmed. | Bidder is charged at close. Athlete cannot be paid. Either money waits forever (today) or the athlete is blocked from proof, the deadline passes, and HYR-15 forfeits the bidder's processing fee and strikes the athlete for a problem that is neither's proof failure. |
| Fallback needed | None. The failure never creates money in escrow. | Needs a new policy and job: wait N days then refund the bidder (HYR-24 O3 suggests 60 days). The bidder already received the sponsorship deliverable, so a refund after delivery is unfair to the athlete, and a block before delivery penalises the bidder. |
| Friction | Athlete must finish Stripe Express onboarding before race day -12, which is typically weeks after the bib is verified. Stripe Express is a short hosted flow. | None until the first win. |
| Code | One predicate on an existing query and its compare-and-set. | New fallback job, new states or policy, athlete-side deadline conflicts. |

Pushback on the HYR-24 provisional "no gate": it called B low-friction, but B's failure mode has no clean resolution in the existing machinery (3.5), while A's failure mode is the cheapest possible outcome (an auction that does not open). The extra friction is real but bounded: the athlete has from bib verification (often weeks) to race day -12, and most athletes sell nothing, so forcing KYC at signup or verification (earlier than A) would cost more conversion than A.

Rejected placements:
- At materialize (create `SCHEDULED` rows only when ready): needlessly early, loses the "opens on" display, and would need a re-materialize trigger when the athlete becomes ready.
- At zone floor price listing (`PUT /zone-floor-prices/:zone`): configuration, not exposure. Blocking it adds friction without protecting money.
- At athlete signup or bib verification: maximum friction for an athlete who may never sell.

### 3.2 Q2: Gate bid acceptance? Recommendation: no

A bid on an already-open auction is accepted even if the athlete's readiness regressed after open (Stripe requested new information). Reasons: regressions are rare and recoverable, the payout self-heals (HYR-14 pays within a tick once ready), refusing bids would stall a live auction and confuse bidders with `auction_not_open`, and `account.updated` flapping would make bidding flaky. The money is never at risk, only delayed. If a regression is observed in practice, the guard is a follow-up (F4) that reuses the `athleteBanned` precedent in `bid-rules.ts`.

### 3.3 Q3: Gate race-result proof submission? Recommendation: no

HYR-21 race-result submission is not a money path at all. Sponsorship proof submission (HYR-13) must stay open: blocking it makes a missed deadline the athlete's fault and triggers `FORFEITED_FEE` plus a strike, charging the bidder a fee for an onboarding problem (see table). Instead the web nudges the athlete on `/account/proofs` when not `READY` (section 5).

### 3.4 Q4: Error code and UI copy. Recommendation: no new API error code in this ticket

The gate sits in a background job, so no HTTP request is refused and there is nothing to return. The suggested `athlete_payouts_not_ready` would be a dead constant. It is reserved for follow-up F4 (the bid-time guard) and for F2 (athlete notification kind). The athlete learns about the gate from the web banner, driven by the existing `GET /athletes/me/connect/status` (no contract change).

Copy (all in one web module, `web/src/lib/connect/payout-gate-copy.ts`):

| Status | Banner text |
|---|---|
| `NOT_STARTED` | "Set up payouts to get paid. Your auctions will not open until payouts are set up." |
| `INCOMPLETE` | "Finish payout setup. Your auctions will not open until it is complete." |
| `RESTRICTED` | "Payouts need attention. Fix your payout details so your auctions can open and you can be paid." |
| `READY` | no banner |

Link target `/account/payouts`. Shown on `/account/entries`, `/account/proofs` and the home page. On `/account/proofs` the copy for an athlete with an awaiting proof adds "You cannot be paid for an approved proof until payouts are set up." (same banner component, `context` prop).

### 3.5 Q5: Fallback if a winning auction cannot be paid (readiness regressed after open)? Recommendation: keep the existing wait, add visibility, decide the refund policy separately

With A the common unpayable case is gone. The residual case is a regression after open, or an athlete who loses payouts later. Existing behaviour stays: auction stays `PROOF_APPROVED`, auto-pays when ready, `payout_stuck` alert at 24 h. A refund is not recommended as the default fallback: by then the athlete has delivered proof and the bidder got what they paid for, so refunding the bidder makes the athlete pay for a Stripe problem. Extending a deadline does not apply (payout has none). The remaining decisions are policy (how long to wait, whether staff may refund, ToS wording) and need product and legal, so they stay in HYR-24 O3 and become F3. Reminder emails to the athlete (F2) are the cheap mitigation.

### 3.6 Q6: Staff override? Recommendation: no

A staff override means a per-athlete or per-auction bypass flag, staff UI (none exists for athletes) and an audit trail, to let money flow to someone Stripe says cannot receive payouts. Funds cannot be transferred anyway (`destination_not_ready` from Stripe). Staff already have the correct lever for a stuck athlete: they can tell the athlete to finish setup, and the gate clears itself the moment readiness flips. YAGNI.

### 3.7 Q7: Rollout, flags and existing data. Recommendation: no feature flag

- Auctions already `OPEN` are untouched (the predicate is only on `SCHEDULED -> OPEN`).
- Dev and QA data: athletes created without Connect columns will no longer open. Fixtures and QA seed scripts must set `READY` columns (plan, task 1). No Stripe call is needed because readiness is database columns.
- No production data exists (bidding is not public yet), so there is no live blast radius. Reverting is a one-line change, so a flag is not worth its config cost.
- Deploy order: ship the web banner before or together with the backend gate, otherwise an athlete's auctions silently fail to open with no explanation.

## 4. Backend design

One new pure-data constant and a narrow edit of one usecase db. No schema change, no migration, no env var, no new endpoint, no change to `AuctionService`, `OpenAuctionsUsecase` or the scheduler.

- New `src/connect/payout-ready-athlete.ts`: exports `PAYOUT_READY_ATHLETE`, a plain `as const` object `{ isBanned: false, stripeConnectAccountId: { not: null }, stripeConnectDetailsSubmitted: true, stripeConnectPayoutsEnabled: true }`. It is data only (no ORM import, same as `OPENABLE_ENTRY` today). Its doc comment states it must stay equivalent to `connectStatus(...) === 'READY'` and names the int spec that proves it.
- `src/auctions/usecases/open-auctions/open-auctions.usecase.db.ts`: `OPENABLE_ENTRY` becomes `{ verificationStatus: 'VERIFIED', athlete: PAYOUT_READY_ATHLETE }`. The same constant feeds `findDue` and the `markOpen` compare-and-set, so a regression between find and mark cannot open an auction.
- Equivalence is proven by an integration spec that runs all four statuses through the real `findDue` and `markOpen`. A unit test on the Prisma where clause cannot prove that (it only checks shape).
- Test fixtures: `src/testing/fixture-utilities.ts` gains `createPayoutReadyAthlete(prisma, overrides)` (sets the three columns) so int specs and QA seeds stay explicit about readiness.

Usecase placement: this is the existing open usecase; no new usecase is warranted (one predicate, no new orchestration).

The payout db duplicates the same three-field predicate inline (`payout-auctions.usecase.db.ts`). Reusing `PAYOUT_READY_ATHLETE` there is a cleanup candidate (F9), not part of this ticket, to keep the diff off the payout money path.

## 5. Web design

No backend contract change. Uses `GET /athletes/me/connect/status` through the existing `authedConnectApi()`.

- New `web/src/lib/connect/PayoutGateBanner.svelte`: takes `api: ConnectApi`, `context: 'entries' | 'proofs' | 'home'`. Fetches status on mount, renders nothing while loading or on error (a banner must not block the page or add an error state), nothing when `READY`, otherwise the copy from `payout-gate-copy.ts` plus a link to `/account/payouts`. Role `status`, text color and contrast matching `PayoutsPanel` badges.
- New `web/src/lib/connect/payout-gate-copy.ts`: pure `payoutGateMessage(status, context): string | null`.
- Wire into `web/src/routes/account/entries/+page.svelte`, `web/src/routes/account/proofs/+page.svelte` and `web/src/routes/+page.svelte` (home shows it only when authenticated; check the existing auth presentation of that page in the plan).
- `PayoutsPanel.svelte` gets one added sentence in its intro text on `/account/payouts/+page.svelte`: "Your auctions open only after payouts are set up."

## 6. Error handling and edge cases (grill, planner-run)

| Branch | Outcome |
|---|---|
| Athlete not ready at `openAt`, ready later | `findDue` selects the auction on the first tick after the webhook or hourly sweep writes `READY`. Window is shortened, `closeAt` unchanged. Same as a late bib verification today. |
| Athlete never ready | Auctions stay `SCHEDULED`, then the existing close step marks them `NO_SALE` at `closeAt`. No money moved. |
| Ready 1 minute before `closeAt` | Opens for under a minute. Harmless (no minimum-window rule exists for late verification either). Noted, not solved. |
| Readiness regresses after open | Auction stays open (3.2). Payout waits (3.5). |
| Readiness flips between `findDue` and `markOpen` | The compare-and-set predicate rejects it (count 0, ignored). |
| Stale flags | The DB columns are the source of truth. Webhook (HYR-49) plus hourly sweep (HYR-55) keep them fresh. The gate does not call Stripe. |
| One athlete, nine zones | Gated together (athlete-level predicate). |
| Cursor paging | Unchanged: `id > cursor` still stable because the predicate is in the query. Existing paging int test keeps passing once its fixtures use a ready athlete. |
| Banned athlete | Still excluded (kept inside `PAYOUT_READY_ATHLETE`). |
| Runner-up fallback (HYR-69) | Unaffected: it acts on `WON -> PAYMENT_FAILED`, long after open. |

## 7. Testing

- Unit: `open-auctions.usecase.db.spec.ts` where-clause expectations change from `{ isBanned: false }` to `PAYOUT_READY_ATHLETE` (both `findDue` and `markOpen`). `payout-gate-copy.spec.ts`, `PayoutGateBanner.spec.ts` (each status, loading, error, api not called for READY copy, link target).
- Integration (throwaway Postgres, existing pattern): `open-auctions.usecase.db.int.spec.ts` gets a table over `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED`, `READY` for `findDue` and `markOpen`, a late-ready case (not returned, then returned after the columns flip), and a banned-but-ready case. The existing cursor-paging case uses `createPayoutReadyAthlete`.
- Equivalence test: for each of the four statuses build the athlete columns with `connectStatus`'s own inputs and assert `findDue` returns the auction iff `connectStatus(...) === 'READY'`.
- Web: `PayoutGateBanner` renders per status; page wiring is covered by the existing page specs staying green plus one new case per page that the banner is present for `NOT_STARTED`.
- Manual QA (test mode, port 5435): seed a verified entry whose `openAt` is in the past with an unready athlete, run a tick, confirm nine `SCHEDULED` rows, set the three columns, tick, confirm nine `OPEN`.

## 8. Size and split

Estimated about 470 lines including tests and docs-in-repo edits, under the 800 cap. Two layers (backend, web), so split into independently mergeable slices:

| Slice | Layer | Est. lines | Depends on |
|---|---|---|---|
| S0 docs: this spec, the plan, HYR-24 D3/O3 and launch checklist E1 updated | docs | about 70 non-spec lines (spec and plan about 400 lines of markdown) | none |
| S1 gate at open | backend | about 190 | S0 |
| S2 web banner | web | about 210 | S0 (parallel to S1) |

Deploy S2 first or with S1.

## 9. Risks

1. Athlete friction or silent non-opening if the web banner is missing (mitigated by deploy order; email F1 closes it).
2. Auctions held back by the payout gate surface as the `auction_held_payout_gate` warn signal once held over 24 h (F5, HYR-80).
3. The residual regress-after-open payout wait remains unbounded until F3 is decided.
4. Predicate duplication with `connectStatus` (three fields in two forms). Mitigated by the equivalence int spec.
5. Stripe onboarding review delays for some individuals could push readiness past `openAt`. The late-open path covers it but shortens the window.

## 10. Out of scope and follow-up tickets

- F1 (shipped in HYR-76, see its spec): Email the athlete when their auctions are held at `openAt` because payouts are not ready (`NotificationKind` `auction_waiting_for_payouts`, dedupe column, deep link `/account/payouts`). Estimate about 250 lines, backend only.
- F2: Reminder cadence for `PROOF_APPROVED` auctions blocked on payouts (day 1, 7, 30), the HYR-14 follow-up already named. About 250 lines.
- F3: Unpayable-athlete policy and tooling (HYR-24 O3, checklist E1): wait versus refund, ToS wording, staff-triggered refund. Needs product and legal first. Policy decided in HYR-78 (hold and chase, no refund); see its spec.
- F4: Bid-time guard with `athlete_payouts_not_ready` if regress-after-open shows up in practice. About 80 lines.
- F5 (done in HYR-80): Visibility metric and HYR-25 alert for `SCHEDULED` auctions past `openAt` held by the gate. Signal `auction_held_payout_gate` (warn, held over 24 h), see `docs/runbooks/payment-job-alerts.md`.
- F6: Athlete read model for per-entry open date and "held by payouts" flag (`GET /athlete/race-entries` extension) and a matching UI row. Backend delivered as `GET /athletes/me/connect/holds` in `docs/specs/2026-12-22-hyr-85-settlement-unready-athlete-guard-design.md` (3.6).
- F7: Pre-open nudge email at race day -14 for verified entries not yet ready.
- F8: Staff-facing readiness view on staff athlete tooling (no staff athlete UI exists).
- F9: Refactor `payout-auctions.usecase.db.ts` and `connect-readiness`-style filters to reuse `PAYOUT_READY_ATHLETE`.
- F10: Decide whether settlement should warn or defer when the leading bid's athlete is not ready at close (HYR-12 settle). Decided in `docs/specs/2026-12-22-hyr-85-settlement-unready-athlete-guard-design.md`: still capture, warn the athlete by email and ops by log.

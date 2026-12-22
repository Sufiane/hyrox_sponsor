# HYR-85: Settlement behaviour when the athlete is not payout-ready at close - Design Spec

Status: PROPOSED. No interactive Q&A was available; every decision is planner judgment with reasoning in section 3. Nothing is implemented.
Ticket: HYR-85 "feat(settlement): guard against unready athlete at auction close" (follow-up F10 of HYR-57, PR #162).
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-85-settlement-unready-athlete-guard-plan.md`.
Related: HYR-57 (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`, 3.2, 3.5, 10), HYR-76 (held-at-open email), HYR-77 (blocked-payout reminders), HYR-69 (runner-up fallback), HYR-74 (earlier-charge wait), HYR-14 (payout), HYR-24 O3 (unpayable-athlete policy).

## 1. Context (verified in the repo)

- `SettleAuctionsUsecase` (`src/auctions/usecases/settle-auctions/`) takes `CLOSED` + `PAYMENT_PENDING` auctions, captures the held card authorization (or charges the saved card), then `markPaid` moves the auction to `AWAITING_PROOF` and notifies bidder and athlete (`settlement_paid_athlete`). Nothing in it reads `Athlete` readiness columns; `loadSettlement` and `notificationSelect` do not select them.
- Payout is a later, separate step: `PayoutAuctionsUsecase` only touches `PROOF_APPROVED`. If the athlete is not ready (or unverified, or banned) it calls `releaseClaim` and returns `ineligible`; `findDue` also filters with `PAYOUT_READY_ATHLETE` so the row is never claimed. It pays within a tick once ready. `payout_stuck` (staff alert) fires 24 h after `updated_at`.
- Between settlement and payout lie at least the race itself and a staff proof review (`proofDeadline` is after `raceDate`). In practice days to weeks.
- HYR-57 gates `SCHEDULED -> OPEN` on `PAYOUT_READY_ATHLETE` (`src/connect/payout-ready-athlete.ts`). Regressions after open are accepted by design (3.2) and the payout waits (3.5).
- Visibility today: HYR-76 emails once per race entry when auctions are held at `openAt` (`payoutHoldNotifiedAt`). HYR-77 emails at +1, +7, +30 days after proof approval for blocked payouts (`payoutRemindersSent`). Nothing tells the athlete at settlement time, and no endpoint exposes either "held" state to the web (HYR-57 F6).

## 2. Problem

An athlete who was ready at open but is not ready at close has a bidder charged for a sponsorship the athlete may not be able to collect on. The ticket asks: capture and hold the payout, or flag (do not capture)?

## 3. Decisions

### 3.1 Q1: Capture or not? Recommendation: still capture, never block settlement on readiness

Settlement behaviour is unchanged for the money path. No new auction state, outcome, column or job.

Why not defer or skip capture:
- The bidder won in good faith on an open auction. The platform accepted that bid (HYR-57 3.2). Refusing to charge turns a payout-side Stripe issue into a lost sale for both parties.
- The card hold expires (`captureBefore`, about 7 days). Deferring capture to wait for readiness risks `charge_expired_for_capture`, forcing the saved-card fallback charge. It also reopens the earlier-charge and `PAYMENT_PENDING` edge cases HYR-74 closed.
- Proof, not capture, is the athlete's deliverable. Capture followed by `AWAITING_PROOF` lets the athlete deliver while setup completes. Payout is already the gated step (HYR-14) and self-heals.
- Failing the auction (`PAYMENT_FAILED` / runner-up fallback) because of athlete readiness would charge the next bidder or strike a good-faith bidder. The fallback exists for bidder payment failure only.

The money risk is bounded: captured funds sit in platform escrow, payout waits, `payout_stuck` and HYR-77 reminders already exist. The unbounded wait is the HYR-57 F3 policy question and stays there.

### 3.2 Q2: What does "guard" mean then? Recommendation: surface it, at settlement time, to the athlete and to ops

Two small additions, both read-only with respect to money:

1. Athlete paid email (`settlement_paid_athlete`): when the athlete is not `READY` at the moment the notification context is built, append one paragraph with the `/account/payouts` link. This is the first moment the athlete learns real money is attached to their setup. No new `NotificationKind` and no new column. Idempotency key unchanged (`auctionId:bidId:settlement_paid_athlete`), so a retried notify cannot double-send.
2. A structured warn log line `settlement_payout_blocked auction=<id> athlete=<id> status=<ConnectStatus>` when the notification context shows a non-`READY` athlete. Ops can grep it; a metric/alert (`HYR-57 F5`) stays out.

Rejected:
- New `Auction` flag or `outcome` such as `PAYOUT_BLOCKED`: derivable (`PROOF_APPROVED` + athlete not ready), already queried by HYR-77 and `payout_stuck`. A column would be a fourth copy of the predicate that can drift.
- Staff alert at settlement: `payout_stuck` at +24 h after approval is the right alert; at settlement the athlete has not delivered yet, so it would be noise.
- Blocking `markPaid` or the `paid` notification: see 3.1.

### 3.3 Q3: Is a second reminder at settlement redundant with HYR-76 or HYR-77?

No. Three distinct states, three moments, one email each:

| State | Email | Ticket |
|---|---|---|
| Held at open (`SCHEDULED`, no money) | `auction_waiting_for_payouts` once per entry | HYR-76 |
| Sold, proof pending, not ready | extra paragraph in `settlement_paid_athlete` | HYR-85 |
| Proof approved, payout blocked | `payout_setup_reminder` +1/+7/+30 days | HYR-77 |

The new paragraph rides on an email that is already sent, so it adds no send volume and no dedupe state.

### 3.4 Q4: Where is readiness read? Recommendation: the settlement db, as a raw status, with no new gate

`notificationSelect` gains the three readiness columns. `loadNotificationContext` (settle db, the only ORM file in that folder) sets `payoutStatus: connectStatus(row)` on `NotificationContext` (`connectStatus` is a pure function, no ORM import). `SettlementNotifier` and `settlement-messages.ts` stay ORM-free. Readiness is read at notify time, not at claim time, deliberately: it is advisory text, a stale read at worst includes or omits one paragraph.

`ConnectStatus` is used rather than a boolean so the copy can follow HYR-57 3.4 (`NOT_STARTED` / `INCOMPLETE` / `RESTRICTED`) later without a contract change. This ticket uses one sentence for all non-`READY` states.

### 3.5 Q5: Fallback bidder handed over (HYR-69)

`handed_over` notifies the runner-up bidder and the athlete through the same `paid` context path (`isFallback`). The same paragraph applies; no special case.

### 3.6 Q6: The held-auction read model. Recommendation: one new athlete endpoint, derived on read, no schema change

HYR-57 F6 asks for a per-entry "held" shape. Neither held state is stored, both are derivable from existing columns:

- `AWAITING_OPEN`: entry `VERIFIED`, athlete not banned and not ready, auctions `SCHEDULED` with `openAt <= now < closeAt` (exact predicate of `NotifyHeldAuctionsUsecaseDb.HELD_ATHLETE` and `findHeld`).
- `AWAITING_PAYOUT`: auctions `CLOSED` with `outcome = PROOF_APPROVED`, athlete not banned and not ready (exact predicate of `NotifyBlockedPayoutsUsecaseDb.blockedApproved`).

Not included: auctions `SCHEDULED` before `openAt` (not held, merely scheduled), and `AWAITING_PROOF` with an unready athlete (not yet blocking anything; covered by the settlement email, section 3.2). Banned athletes are excluded, consistent with both notifiers; a ban has its own UI.

Endpoint: `GET /athletes/me/connect/holds` on the existing `ConnectController` (same JWT guard, same `athletes/me/connect` prefix as `status`). Rationale for a new endpoint instead of extending existing ones:
- `GET /athlete/proofs` only lists auctions that have proofs, and cannot show held `SCHEDULED` auctions at all.
- `GET /athletes/me/connect/status` is a Stripe readiness view; mixing auction state into it couples two concerns and every page that fetches status (the HYR-57 banner) would pay for the extra queries.
- No athlete race-entry list endpoint exists; adding one is much larger than this need.

Response (all dates ISO strings on the wire, `Date` in code):

```ts
type PayoutHoldKind = 'AWAITING_OPEN' | 'AWAITING_PAYOUT';

type PayoutHold = {
  kind: PayoutHoldKind;
  raceEntryId: RaceEntryId;
  raceName: string;
  raceDate: Date;
  auctionCount: number;
  since: Date;
  deadlineAt: Date | null;
};

type PayoutHoldsResponse = {
  payoutStatus: ConnectStatus;
  holds: PayoutHold[];
};
```

Field semantics:
- `payoutStatus`: same value as `GET .../status`. Lets the web render the right copy and the right CTA from one call. When `READY`, `holds` is always `[]` (usecase short-circuits; no auction query).
- One `PayoutHold` per (race entry, kind). An entry can appear twice (some zones held at open, others already approved and blocked).
- `since`: `AWAITING_OPEN` is the earliest `openAt` among the held zones. `AWAITING_PAYOUT` is the earliest `sponsorshipProof.reviewedAt`. Matches the clocks HYR-76 and HYR-77 use.
- `deadlineAt`: `AWAITING_OPEN` is the earliest `closeAt` (after it the auctions end `NO_SALE`, "set up before X or these auctions never open"). `null` for `AWAITING_PAYOUT` (no deadline, HYR-57 3.5; copy must not invent one).
- Deliberately omitted: amounts (HYR-77 avoids gross vs payout exposure until copy is final), per-zone detail, bidder identity, auction ids. `auctionCount` plus `raceEntryId` is enough for the athlete banners and deep links. Adding fields later is non-breaking.
- Sorted by `since` ascending, then `raceEntryId`, then kind. No pagination: bounded by nine zones per entry and the athlete's entries; the HYR-57 notifiers already assume the same bound.
- No staff variant now. The shape is athlete-id-agnostic (usecase takes an `AthleteId`), so a staff endpoint (HYR-57 F8) is a controller-only addition later.

Auth and errors: unauthenticated returns the existing `invalid_token` from `requireAthleteId`; an unknown athlete uses the existing `athlete_not_found` path (`ConnectService.requireAthlete` precedent). No new error code.

### 3.7 Q7: Usecase placement

The read model is a one-operation read with its own queries and a small reduction (group by entry and kind, min dates). Per the project convention it is a usecase: `src/connect/usecases/list-payout-holds/` with `list-payout-holds.usecase.ts`, `list-payout-holds.usecase.db.ts` (only ORM file) and a thin delegate on `ConnectService` (`listPayoutHolds`). The settlement additions edit existing files and add no usecase.

Query predicates are currently duplicated in the two notifier dbs. This ticket adds `src/connect/payout-hold-filters.ts` (data only, builds `Prisma.AuctionWhereInput` values, same `import type { Prisma }` precedent as `blockedApproved`) and uses it only in the new db. Migrating the two notifier dbs onto it is a separate cleanup ticket (section 8, F-b) to keep this diff off shipped notification code. The new db's int spec proves equivalence with both notifiers by running the same fixtures through each.

## 4. Error handling and edge cases

| Branch | Outcome |
|---|---|
| Athlete ready at open, not ready at close | Settle captures as today; athlete email has the setup paragraph; warn log; payout waits (HYR-14). |
| Athlete ready at close, not at approval | Settlement email unchanged (no paragraph). HYR-77 covers it from +1 day. |
| Athlete becomes ready between context load and send | Possibly one superfluous paragraph. Accepted (advisory). |
| `loadNotificationContext` returns null / notify throws | Unchanged: notifier swallows and logs; settlement result unaffected. |
| Banned athlete at close | Not special-cased here (ban handling is separate). `payoutStatus` is still derived only from Connect columns. |
| Holds read, athlete `READY` | `holds: []`, one athlete read, no auction query. |
| Holds read, unready, no held auctions | `holds: []` with `payoutStatus` non-`READY`. |
| Same entry, both kinds | Two `PayoutHold` rows. |
| Clock skew on `now` | `AWAITING_OPEN` uses a single `now` per request from the usecase argument (injected clock, matching other usecases). |
| Stale readiness columns | Source of truth is the DB columns kept fresh by the webhook plus hourly sweep (HYR-49, HYR-55). No Stripe call on read. `status` endpoint's lazy first sync is not repeated here. |

## 5. Testing

- Unit (`settlement-messages.spec.ts`): athlete paid message with `payoutStatus` `READY` has no setup paragraph; with each of the three other statuses it does, contains the `/account/payouts` link, and keeps the idempotency key. Bidder messages never include it.
- Unit (`settlement-notifier.spec.ts`): non-`READY` context logs `settlement_payout_blocked`; `READY` does not.
- Unit (`settle-auctions.usecase.spec.ts`): capture, `markPaid` and totals are identical for ready and unready athletes (regression guard for 3.1).
- Db (`settle-auctions.usecase.db.spec.ts` and int): `loadNotificationContext` maps the four column combinations to the four `ConnectStatus` values via `connectStatus`.
- Usecase unit (`list-payout-holds.usecase.spec.ts`, nested describes): ready athlete returns empty without calling the holds query; reduction groups by entry and kind; `since` and `deadlineAt` are the min values; `deadlineAt` null for `AWAITING_PAYOUT`; ordering.
- Db int (`list-payout-holds.usecase.db.int.spec.ts`, throwaway Postgres): fixtures for each exclusion (pre-open `SCHEDULED`, `AWAITING_PROOF`, banned, other athlete's entry, ready athlete) and each inclusion; the same fixtures run through `NotifyHeldAuctionsUsecaseDb.findHeld` and `NotifyBlockedPayoutsUsecaseDb.findDue` agree on membership (equivalence).
- Controller spec: `GET holds` requires auth, delegates to the service, returns the response unchanged.
- One end-to-end int spec (`close-then-settle` pattern): unready athlete, close then settle, assert `AWAITING_PROOF`, escrow captured, athlete email contains the link.

## 6. Size and split

Estimated about 600 lines including tests and docs, under the 800 cap. Two independent backend slices, one layer and one actor each:

| Slice | Layer | Est. lines | Depends on |
|---|---|---|---|
| S1 settlement visibility (3.2, 3.4) | backend, athlete | about 200 | none |
| S2 held-auction read model (3.6, 3.7) | backend, athlete | about 380 | none (parallel to S1) |
| S3 web consumption (banner row, `/account/proofs`, entries page) | web | not planned here; contract in 3.6 | S2 |

Docs (this spec and the plan) travel with S1. If the coordinator prefers one PR it still fits under 800, but two PRs keep the money-adjacent settle edit separate from a read-only endpoint.

New-feature classification: S1 is the ticket (HYR-57 F10). S2 is HYR-57 F6 and not part of the ticket text; it is recommended as its own ticket/PR (HYR-85-b) so S1 can merge without it.

## 7. Risks

1. Capture-then-wait leaves captured funds with an athlete who may never become ready. Unchanged from HYR-57 3.5; bounded only by F3 (policy). This ticket makes it more visible, not shorter.
2. Predicate drift: the read model is the third place the held and blocked predicates live. Mitigated by one shared filter file plus the equivalence int spec; consolidation is F-b.
3. The paragraph in the settlement email says payouts are not set up even if the athlete fixed it in the last seconds. Advisory only.
4. An athlete-visible "held" list may raise support questions on `AWAITING_PAYOUT` having no deadline. Copy must stay neutral; `deadlineAt: null` is explicit for the web.

## 8. Out of scope and follow-ups

- F-a: Policy for unpayable athletes (wait versus refund, ToS, staff-triggered refund) = HYR-57 F3 / HYR-24 O3.
- F-b: Point `NotifyHeldAuctionsUsecaseDb`, `NotifyBlockedPayoutsUsecaseDb` and `PayoutAuctionsUsecaseDb` at the shared filter file (HYR-57 F9).
- F-c: Staff view of the same read model (HYR-57 F8), controller-only.
- F-d: Metric and alert for held auctions and settle-time blocks (HYR-57 F5): can key on the `settlement_payout_blocked` log.
- F-e: Web: banner rows and copy per kind and status (S3).
- F-f: Per-status copy in the settlement email (this ticket uses one sentence).
- F-g: Bid-time guard (HYR-57 F4) if regress-after-open is frequent.

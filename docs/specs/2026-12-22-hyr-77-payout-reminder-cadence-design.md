# HYR-77: Reminder cadence for athletes with blocked payouts - Design Spec

Status: PROPOSED. No interactive Q&A was available, so every open question was resolved by planner judgment (section 3). Nothing is implemented.
Ticket: HYR-77 "feat(payouts): reminder cadence for athletes with blocked payouts" (follow-up F2 of HYR-57, spec section 10).
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-77-payout-reminder-cadence-plan.md`.
Related: HYR-57 (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`), HYR-76 (`docs/specs/2026-12-22-hyr-76-payout-hold-athlete-email-design.md`, branch `hyr-76`, not merged), HYR-14 (payout), HYR-15 (proof reminder precedent), HYR-25 (`payout_stuck`).

## 1. Context (verified in the repo)

- Two different "blocked on payouts" populations exist. They must not be confused:
  1. Held before open (HYR-76): auction `SCHEDULED`, `openAt` passed, athlete not ready. One email per race entry, `race_entries.payout_hold_notified_at`, bounded by `closeAt`. Out of scope here.
  2. Approved but unpaid (this ticket, and the literal text of HYR-57 F2): auction `CLOSED` + `outcome = PROOF_APPROVED`, money captured, athlete not ready. `PayoutAuctionsUsecaseDb.findDue` filters `eligibleAthlete()` so these rows are never claimed, never retried, never bump `payoutAttempts`, and wait with no deadline (HYR-57 3.5). Only signal today: `payout_stuck` (staff alert) at `updated_at` older than 24 h.
- Approval time: `ReviewProof` sets `sponsorshipProof.reviewedAt` in the same transaction that sets `outcome = PROOF_APPROVED`. `auctions.updated_at` is not a stable anchor (any write bumps it). Use `reviewedAt`.
- Notification port: `Notifier.send(OutboundMessage)`; pure builders in `*-messages.ts`; a `*Notifier` wrapper swallows failures (`PayoutNotifier`, `ExpireNotifier`). Precedents for at-most-once: `proofReminderSentAt` (HYR-15) and `payoutHoldNotifiedAt` (HYR-76): claim by compare-and-set `updateMany`, send only if the claim won.
- HYR-76 puts the "not payout-ready" predicate in its usecase db as a local `NOT_PAYOUT_READY` (complement of `PAYOUT_READY_ATHLETE`, `src/connect/payout-ready-athlete.ts`).
- Tick: `AuctionService.runLifecycleTick` runs phases in `guarded(...)`; payout and expiry run in parallel in `Promise.all`. `WEB_BASE_URL` already exists for deep links.

## 2. Problem

An athlete whose proof was approved but who cannot be paid gets no message beyond (at most) the HYR-76 pre-open email. Staff see `payout_stuck` after 24 h but cannot act on the athlete's behalf. The money is owed; the cheapest mitigation (HYR-57 3.5, F2) is to remind the athlete on a bounded cadence until they fix setup.

## 3. Decisions

### 3.1 Q1: Which population? Recommendation: `PROOF_APPROVED` blocked auctions only

Matches the ticket text and HYR-57 F2. Held-before-open reminders are a different state machine (bounded by `closeAt`, no money yet) and stay at "once" from HYR-76. If product wants repeat holds emails, that is a separate ticket (section 9, F-a).

### 3.2 Q2: Cadence. Recommendation: day 1, 7, 30 after approval, then stop (3 reminders max)

Constant `PAYOUT_REMINDER_SCHEDULE_MILLIS = [1 day, 7 days, 30 days]` measured from the entry's earliest blocked approval (3.4). This is the cadence HYR-57 F2 already names. Day 1 lines up with `payout_stuck` (24 h) so staff and athlete are nudged together. No infinite reminders: after the third, the case is a staff / policy matter (HYR-24 O3, HYR-57 F3). Constants live in code like `THRESHOLDS` in `job-health.signals.ts`; no env knobs (YAGNI, changing the cadence is a deploy of a one-line constant, same as other thresholds).

### 3.3 Q3: State. Recommendation: one counter on `race_entries`, `payout_reminders_sent Int @default(0)`

- Options: per auction (up to 9 emails per slot for one root cause, rejected), per athlete (cannot tell which race, and mixes entries, rejected), timestamp column (cannot express "which slot", rejected), counter per race entry (chosen).
- One additive migration: `ALTER TABLE race_entries ADD COLUMN payout_reminders_sent integer NOT NULL DEFAULT 0;` Non-blocking in Postgres 11+ (constant default), no backfill. Prisma field `payoutRemindersSent Int @default(0) @map("payout_reminders_sent")`.
- Relation to HYR-76 `payout_hold_notified_at`: independent. Different trigger and moment (pre-open hold vs post-approval wait). Both can fire for the same entry over its life; the copy of each stands alone. No shared state, no change to HYR-76 semantics.
- The counter is never reset. Known gap: zones approved after the entry already used its 3 reminders get no reminder (section 9).

### 3.4 Q4: Which slot is due, and what if ticks were down? Recommendation: slot index from elapsed time, claim jumps straight to it

- Entry anchor = the minimum `sponsorshipProof.reviewedAt` over the entry's blocked approved auctions (`status CLOSED`, `outcome PROOF_APPROVED`, `reviewedAt not null`).
- Due: `payoutRemindersSent < 3` and `now - anchor >= SCHEDULE[payoutRemindersSent]`.
- DB pre-filter (exact, not a scan): `OR` over slots i of `{ payoutRemindersSent: i, auctions: { some: { blocked-approved, sponsorshipProof.reviewedAt <= now - SCHEDULE[i] } } }`. "Some auction approved before threshold" is equivalent to "min anchor before threshold", so DB and code agree.
- The usecase computes `elapsedSlots = count of SCHEDULE offsets <= now - anchor` and claims `payoutRemindersSent: sent -> elapsedSlots`. After an outage, one email is sent and missed slots are skipped, never a burst of three.
- Claim is a compare-and-set `updateMany` (`where: { id, payoutRemindersSent: sent, <entry still blocked> }`), at-most-once per slot: a crash after claim loses that reminder, same accepted trade-off as HYR-15 and HYR-76. Provider idempotency key `${raceEntryId}:payout_setup_reminder:${elapsedSlots}` is a second line of defence.

### 3.5 Q5: Stop conditions. Recommendation: encoded in the same predicate for find and claim

Blocked entry = verified-email athlete, not banned, NOT payout-ready, with at least one `CLOSED` + `PROOF_APPROVED` auction. Therefore reminders stop automatically when:
- athlete becomes ready (predicate false; payout then completes via the payout phase);
- athlete banned (predicate false);
- every approved auction leaves `PROOF_APPROVED` (paid out `COMPLETED`, refunded, disputed, anything else), so there is nothing owed;
- three reminders sent (counter);
- email unverified: never matches (no claim, nothing sent). If they verify later, the first tick after sends one reminder for the elapsed slot (3.4).
A NO_SALE or non-approved auction is never in the predicate, so it can never trigger a reminder. The claim re-checks the predicate (including readiness), so an athlete who fixes setup between find and claim is not emailed. A flip between claim and send is harmless (email says "if you have not already").

### 3.6 Q6: Where does it run? Recommendation: new usecase `NotifyBlockedPayoutsUsecase`, new tick phase after the payout phase

- Folder `src/auctions/usecases/notify-blocked-payouts/` with its own `*.usecase.db.ts`, `*.module.ts`, notifier and messages files, shaped exactly like `notify-held-auctions` (HYR-76). The payout usecase (money path) is untouched.
- Phase `guarded('notify_blocked_payouts', ...)`, sequenced after the `Promise.all` of the payout phase inside the tick, so an athlete paid out in this tick is already `COMPLETED` and excluded. Result `payoutRemindersSent` is added to the tick totals and the scheduler log line. Name avoids the existing `remindersSent` (proof deadline reminders).
- Paged with `processInBatches` (cursor on race entry id). Steady-state result set is the blocked entries that are due, usually empty.

### 3.7 Q7: Shared predicate. Recommendation: extract `NOT_PAYOUT_READY_ATHLETE` into `src/connect/not-payout-ready-athlete.ts`, HYR-76 db imports it

Two usecases now need the complement of `PAYOUT_READY_ATHLETE`. A small data-only constant next to it (no ORM import) is cheaper than a second copy. It carries the same "must stay equivalent to `connectStatus(...) !== 'READY'`" note and an int spec proving it over the four statuses. This edits the HYR-76 db file by about 6 lines, so this work stacks on the `hyr-76` branch (3.9).

### 3.8 Q8: Copy. Recommendation: one builder, kind `payout_setup_reminder`, placeholder copy, no promises

- New `NotificationKind`: `payout_setup_reminder`.
- Content: race name, number of approved sponsorships waiting (zone count only, no amounts, to avoid exposing gross vs payout until needed), days since approval, link `${WEB_BASE_URL}/account/payouts`, `Reference: <raceEntryId>`. Third reminder adds "This is the last automatic reminder." No wording about refunds, deadlines or forfeiture (HYR-57 F3 is undecided, ToS not final).
- Copy is a placeholder like HYR-76 (going live without lawyer review; HYR-23 precedent). Flag it in the PR description. Subject: "Set up payouts to receive your sponsorship payout for <race>".
- Send failures are swallowed and logged by class only (no email in logs), `heldNotified`-style: count only successful sends.

### 3.9 Q9: Branching and ordering. Recommendation: stack on `hyr-76`

HYR-76 is unmerged (branch `hyr-76`, one commit on top of this branch's base). Both edit `notifier.ts` (kind union), `auction.service.ts` (tick totals), `auction-scheduler.task.ts` (log line) and the HYR-76 db constant. Stacking avoids three trivial conflicts. If HYR-76 merges first, rebase onto main.

## 4. Backend design

- `prisma/schema.prisma`: `RaceEntry.payoutRemindersSent`. Migration `prisma/migrations/20261222120000_add_race_entry_payout_reminders_sent/migration.sql` (one statement).
- `src/connect/not-payout-ready-athlete.ts`: exported data constant (the three-way `OR`).
- `src/auctions/usecases/notify-blocked-payouts/`:
  - `payout-reminder-schedule.ts`: `PAYOUT_REMINDER_SCHEDULE_MILLIS`, pure `dueSlot(anchor, now, sent): number | null` (returns elapsed slot index when strictly greater than `sent`, else `null`) and `earliestAnchor(dates)`. Pure, unit-tested, no ORM.
  - `notify-blocked-payouts.usecase.db.ts`: `findDue(now, after, limit): Promise<BlockedTarget[]>` and `claim(id, expectedSent, newSent): Promise<boolean>`. Only file importing Prisma. `BlockedTarget = { raceEntryId, raceName, athlete: {name, email}, sent: number, approvedAt: Date[], blockedCount: number }` (select auctions' `reviewedAt` and count in the same query, no N+1).
  - `notify-blocked-payouts.usecase.ts`: `execute(now): Promise<number>`; per target `dueSlot`, `claim`, `notifier.notifyBlocked(...)`; errors caught per target.
  - `blocked-payouts-notifier.ts` and `blocked-payouts-messages.ts`: mirror HYR-76 files.
  - `notify-blocked-payouts.module.ts`; registered in `AuctionsModule`.
- `src/notifications/notifier.ts`: add `'payout_setup_reminder'`.
- `src/auctions/auction.service.ts` and `auction-scheduler.task.ts`: new phase and `payoutRemindersSent` in totals and log.
- `docs/runbooks/payment-job-alerts.md`: payout section gains "athlete is reminded at day 1, 7, 30; a `payout_stuck` case older than 30 d has exhausted reminders: staff contact the athlete".
- No controller, no DTO, no web change, no new env var, no feature flag. Reuses `WEB_BASE_URL`.

## 5. Error handling and edge cases (self-grill)

| Case | Behaviour |
|---|---|
| Athlete ready, auction not yet paid (payout lease or tick lag) | Predicate false, no email |
| Athlete ready then regresses | Entry is blocked again; counter continues from where it was, no reset, no duplicate of an already-sent slot |
| Several zones approved on different days | Anchor is the earliest; one email per slot per entry; email shows count |
| Dispute resolution returns an auction to `PROOF_APPROVED` with an old `reviewedAt` | Slot derived from the old anchor; at most one catch-up email; acceptable |
| `reviewedAt` null on a `PROOF_APPROVED` row (data anomaly) | Excluded by predicate; `payout_stuck` still covers it |
| Notifier throws / provider down | Swallowed, logged by error class; slot is lost for that entry (at-most-once, as HYR-76, HYR-15) |
| Two ticks overlap or two instances | CAS on `payoutRemindersSent = expected` lets one win |
| Unverified email, blocked | No email, no claim; reminded after verifying |
| Banned athlete | Never reminded |
| Race with HYR-76 | Independent columns, independent copy; possible but non-overlapping in time (hold email is pre-open, reminders need an approved proof) |
| Unbounded scan cost | DB OR pre-filter returns only due entries; no new index (`race_entries` small, `auctions(raceEntryId, ...)` already indexed) |

## 6. Testing

- Unit (`*.spec.ts`, nested `describe` per condition): `payout-reminder-schedule.spec.ts` (each slot boundary, skipped slots, already sent, exhausted), messages spec (link, count, last-reminder line, idempotency key, no amounts), notifier spec (success true, failure false, no email in log), usecase spec (not due, due, claim lost, send fails, error per target does not stop the batch, returns count of sent), db spec (where-clause shape).
- Integration (throwaway Postgres, existing pattern): db int spec over `NOT_STARTED / INCOMPLETE / RESTRICTED / READY`, banned, unverified email, outcome `COMPLETED`, `NO_SALE`, due vs not due per slot, CAS lost, multi-zone anchor. `not-payout-ready-athlete` equivalence spec. A tick int spec: blocked approved auction at day 1 gets one email, second tick sends none, day 7 sends the next, athlete made ready stops it, payout completes.
- Existing HYR-76 specs stay green after the constant extraction.

## 7. Size and split

Estimated about 760 lines including tests and docs (source about 260, tests about 470, docs and migration about 30). That is near the 800 cap. Recommended split, both backend-only, stacked:

| Slice | Content | Est. lines | Depends on |
|---|---|---|---|
| A | Migration + schema, shared `NOT_PAYOUT_READY_ATHLETE` (+ HYR-76 db edit), schedule helper, db, usecase, notifier, messages, module, notification kind, all their unit and db int specs | about 560 | `hyr-76` |
| B | Wire into `AuctionService` tick and scheduler log, tick int spec, runbook edit | about 200 | A |

Single PR is viable (about 760) but leaves no margin; two slices is the default recommendation. No web slice, no schema-only ticket (the migration is one line and ships with its consumer).

## 8. Risks

1. Placeholder copy goes to athletes without legal review (as HYR-76). Mitigation: no refund/deadline language.
2. At-most-once means a lost slot on provider failure; cadence has two more chances, and `payout_stuck` is the backstop.
3. Never-reset counter leaves late-approved zones unreminded after the third slot (section 9, F-b).
4. Stacked on unmerged HYR-76: rebase needed if HYR-76 changes.

## 9. Out of scope and follow-up tickets

- F-a: Repeat reminders for the HYR-76 pre-open hold (bounded by `closeAt`), only if product wants it.
- F-b: Reset or per-approval counter when new zones are approved after exhaustion.
- F-c: Staff-visible "reminders exhausted" signal (HYR-25 `payout_stuck` older than 30 d plus counter 3).
- F-d: Web banner on `/account/proofs` for approved-but-unpaid (HYR-57 F6 territory).
- F-e: Final copy review and ToS wording together with HYR-57 F3 (unpayable-athlete policy).
- F-f: Reuse `PAYOUT_READY_ATHLETE` / the new constant in `payout-auctions.usecase.db.ts` (HYR-57 F9).

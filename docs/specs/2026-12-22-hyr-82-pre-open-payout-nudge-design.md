# HYR-82: Pre-open payout nudge at race day -14 - Design Spec

Status: PROPOSED. No interactive Q&A available; every open question resolved by planner judgment (section 3). Nothing implemented.
Ticket: HYR-82 "pre-open payout nudge at race day -14" (follow-up F7 of HYR-57).
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-82-pre-open-payout-nudge-plan.md`.
Related: HYR-57 gate (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`), HYR-76 hold email (`...-hyr-76-payout-hold-athlete-email-design.md`), HYR-77 reminder cadence (`...-hyr-77-payout-reminder-cadence-design.md`). All three are merged on this branch's base.

## 1. Context (verified in the repo)

- Auctions are materialized as `SCHEDULED` rows as soon as a race entry is `VERIFIED` and the race is still ahead (`MaterializeAuctionsUsecaseDb.findCandidates`, skipped when `closeAt <= now`). `openAt` = local midnight at race date -12 d, `closeAt` = -5 d (`src/auctions/auction-window.ts`, `OPEN_DAYS_BEFORE_RACE = 12`).
- HYR-57 gate: `OpenAuctionsUsecaseDb` only opens auctions whose athlete matches `PAYOUT_READY_ATHLETE` (`src/connect/payout-ready-athlete.ts`). Others stay `SCHEDULED`.
- HYR-76: `NotifyHeldAuctionsUsecase` emails once per race entry AFTER `openAt` has passed (`openAt <= now < closeAt`), dedupe column `race_entries.payout_hold_notified_at`, CAS claim then send. Local const `HELD_ATHLETE = { isBanned: false, emailVerifiedAt: { not: null }, OR: [...NOT_PAYOUT_READY_ATHLETE] }` in `notify-held-auctions.usecase.db.ts`.
- HYR-77: `NotifyBlockedPayoutsUsecase` reminds athletes whose auctions are `CLOSED` + `PROOF_APPROVED` and unpaid, counter `race_entries.payout_reminders_sent`. Different population (post-approval, money owed).
- Pattern for all of them: usecase + own `*.usecase.db.ts` + `*-notifier.ts` (swallows send failures, logs error class only) + `*-messages.ts` (pure builder) + module, run via `guarded(...)` in `AuctionService`, paged with `processInBatches`.
- Tick runs every scheduler interval; `NotificationKind` already has `auction_waiting_for_payouts` and `payout_setup_reminder`.

## 2. Problem

The gate only tells the athlete after the auctions failed to open (HYR-76, at race -12 d). By then the sale window (12 d to 5 d) has already started losing time. A heads-up two days earlier lets most athletes finish Stripe Connect onboarding in time so the gate rarely bites.

## 3. Decisions

### 3.1 Trigger. Recommendation: a new tick phase (cron sweep), not an event

Phase `guarded('notify_pre_open', ...)` in `AuctionService`, same scheduler tick as the others. Event-driven is not possible: nothing "happens" at -14 d, time just passes.

### 3.2 Which entries qualify. Recommendation: derive from the `SCHEDULED` auctions, window anchored on `openAt - 2 days`

Entry qualifies when ALL hold:
- `verificationStatus = VERIFIED`
- athlete: not banned, email verified, NOT payout-ready (same predicate as HYR-76 `HELD_ATHLETE`)
- has an auction with `status = SCHEDULED`, `openAt > now`, `openAt <= now + 48 h` (that is `now >= openAt - 2 d`, race day -14 local midnight)
- `payoutPreOpenNudgedAt IS NULL`

Why anchor on `openAt` rather than recomputing from race date: `openAt` is the stored truth the gate uses, already tz-aware, and the existence of a `SCHEDULED` row proves the entry is auction-eligible (verified, race ahead, floor prices exist). Constant `PRE_OPEN_NUDGE_LEAD_DAYS = 2` goes in `auction-window.ts`, next to the other window constants. The 48 h is plain millisecond arithmetic, so on a DST change the nudge instant can drift by one hour from local midnight. Accepted; it is a nudge.

Catch-up: an entry verified inside the window (race -13 d, say) is materialized with `openAt` less than 48 h away, qualifies on the next tick and gets the nudge immediately, copy says "soon". An entry verified after `openAt` never qualifies (`openAt > now` fails); HYR-76 covers it.
Windows stop at `openAt`, so no nudge once auctions are due to open or are held.

### 3.3 Idempotency. Recommendation: new nullable column `race_entries.payout_pre_open_nudged_at`, CAS claim then send

Same mechanics as HYR-76 `payoutHoldNotifiedAt`: `updateMany` with the full qualification predicate in the `where` and `payoutPreOpenNudgedAt: null`; send only if `count === 1`. At-most-once: a crash or provider failure after claim loses the nudge (accepted, same trade-off as HYR-15/76/77; HYR-76 hold email is the backstop). One nudge per race entry for life.

Rejected alternative: reuse `payoutHoldNotifiedAt`. No migration, but a nudge would then suppress the hold email, which is the more important message (it fires when auctions are actually blocked). Rejected. Rejected alternative: no state, send daily in the window. Spam and no stop condition.

One additive migration: `ALTER TABLE race_entries ADD COLUMN payout_pre_open_nudged_at timestamptz(3);` Nullable, no default, no backfill, non-blocking. Existing entries already inside the window at deploy get one nudge on first tick; entries past `openAt` get none (predicate).

### 3.4 Interaction with HYR-76 and HYR-77. Recommendation: independent, three columns, three messages, no suppression

| Message | Moment | Column | Kind |
|---|---|---|---|
| HYR-82 nudge | `openAt - 2 d` to `openAt` | `payout_pre_open_nudged_at` | `payout_setup_nudge` (new) |
| HYR-76 hold | after `openAt`, auctions held | `payout_hold_notified_at` | `auction_waiting_for_payouts` |
| HYR-77 reminders | after proof approval, unpaid | `payout_reminders_sent` | `payout_setup_reminder` |

Time windows of the three never overlap in state (SCHEDULED before open, SCHEDULED held after open, CLOSED+PROOF_APPROVED). An athlete who ignores the nudge gets the hold email two days later; copy differs ("your auctions will open in N days" vs "your auctions have not opened"). Not suppressing the hold email is deliberate: a user who ignored a heads-up needs the stronger "it is blocked now" message. No change to HYR-76/77 code semantics.

### 3.5 Stop conditions. Same predicate in find and claim

No nudge if athlete ready, banned, email unverified, entry not verified, auctions already open/closed/past `openAt`, or already nudged. Claim re-checks all of it, so an athlete who finishes setup between find and claim is not emailed. A flip between claim and send is harmless (copy says "if you have not already").

### 3.6 Shared predicate. Recommendation: extract `HELD_ATHLETE` to `src/connect/unready-notifiable-athlete.ts`

Now two consumers (HYR-76 db, HYR-82 db) with the same local const. Extract as `UNREADY_NOTIFIABLE_ATHLETE` (data-only, imports `NOT_PAYOUT_READY_ATHLETE`, no ORM). HYR-76 db imports it (about 3 line edit, its existing specs stay green because the where-shape is identical). Cheaper than a third copy and avoids drift.

### 3.7 Copy. Recommendation: one pure builder, kind `payout_setup_nudge`, placeholder copy

- Subject: `Set up payouts before your <race> auctions open`
- Body: auctions for `<race>` open in about N days (N = whole days until `openAt`, min 1); they only open once payouts are set up; link `${WEB_BASE_URL}/account/payouts`; "If you have already finished, ignore this."; `Reference: <raceEntryId>`.
- Idempotency key `${raceEntryId}:payout_setup_nudge`.
- No refund, deadline or forfeiture wording. Placeholder copy, flag in PR description (HYR-23/76 precedent; final copy is follow-up F-b).
- New `NotificationKind` member `payout_setup_nudge`.

### 3.8 Placement. Recommendation: after `materialize`, before `open`, inside `materializeThenOpen`

Order: materialize, notify_pre_open, open, notify_held. Entries materialized this tick are nudged in the same tick when inside the window. Because the window requires `openAt > now` and open requires `openAt <= now`, running before or after open is functionally identical; before open reads naturally. Result `preOpenNudged` added to tick totals and the scheduler log line.

### 3.9 Not ready scope. Recommendation: "not ready" includes NOT_STARTED, INCOMPLETE and RESTRICTED alike

Same as the gate. We do not distinguish "never started" from "needs more info"; the link goes to the payouts page that already handles each state.

## 4. Backend design

- `prisma/schema.prisma`: `RaceEntry.payoutPreOpenNudgedAt DateTime? @map("payout_pre_open_nudged_at") @db.Timestamptz(3)`; migration `prisma/migrations/20261222140000_add_race_entry_payout_pre_open_nudged_at/migration.sql`.
- `src/auctions/auction-window.ts`: export `PRE_OPEN_NUDGE_LEAD_DAYS = 2` and pure `preOpenNudgeLeadMillis()`-style helper or constant millis (decide in impl; pure, unit tested).
- `src/connect/unready-notifiable-athlete.ts`: shared predicate (3.6).
- `src/auctions/usecases/notify-pre-open-payouts/`:
  - `notify-pre-open-payouts.usecase.db.ts`: `findDue(now, after, limit): Promise<PreOpenTarget[]>`, `claim(id, now): Promise<boolean>`. Only Prisma importer. Selects the earliest qualifying `openAt` (auctions filter `SCHEDULED`, `openAt` in `(now, now+lead]`, `orderBy openAt asc, take 1`) so the notifier can say "N days".
  - `notify-pre-open-payouts.usecase.ts`: `execute(now): Promise<number>`; claim, then `notifier.notifyPreOpen(target, now)`; per-target try/catch; returns sent count.
  - `pre-open-payouts-notifier.ts`, `pre-open-payouts-messages.ts`: mirror HYR-76.
  - `notify-pre-open-payouts.module.ts`, registered in `AuctionsModule`.
- `src/notifications/notifier.ts`: add `'payout_setup_nudge'`.
- `src/auctions/auction.service.ts`, `auction-scheduler.task.ts`: phase, `preOpenNudged` total and log field.
- `docs/runbooks/payment-job-alerts.md`: one line next to the existing HYR-76/77 notes.
- No controller, DTO, web change, env var or flag.

## 5. Edge cases (self-grill)

| Case | Behaviour |
|---|---|
| Athlete becomes ready before nudge | Predicate false, no email |
| Ready, nudged, then regresses | Already nudged; HYR-76 covers it at open |
| Multiple entries (different races) | One nudge per entry, each names its race |
| Entry verified inside the window | Nudged on first tick after materialize, "N=1" copy |
| Entry verified after `openAt` | No nudge; HYR-76 |
| Race entry later rejected/un-verified | `verificationStatus` in predicate, no nudge |
| Auctions all deleted/opened | No `SCHEDULED` auction in window, no nudge |
| Provider down | Swallowed, logged by class; slot lost (at-most-once) |
| Two overlapping ticks / instances | CAS decides one winner |
| Existing in-window entries at deploy | One nudge each on first tick (intended) |
| Unverified email | Never matches; no nudge (HYR-76 same rule) |
| Scan cost | Filter hits `auctions(status, openAt, closeAt)` index; steady-state result is empty |

## 6. Testing

- Unit: messages spec (subject, link, N days incl. minimum 1, key, reference), notifier spec (true on success, false and class-only log on failure), usecase spec (claim lost, send fails, error per target does not stop batch, count), db spec (where/select shape, claim shape, branded mapping), `auction-window` spec for the lead constant, shared predicate spec equivalence (see below). Nested `describe` per condition.
- Integration (throwaway Postgres): db int spec over `NOT_STARTED/INCOMPLETE/RESTRICTED/READY`, banned, unverified email, unverified entry, openAt before/inside/after window (boundary exactly 48 h and exactly `now`), already nudged, CAS lost. Tick-level int: nudge once, second tick none, ready athlete none, then past `openAt` hold email still fires (independence from HYR-76).
- `AuctionService` and scheduler specs: new phase wired, failure isolated (`guarded` fallback 0), log line contains `preOpenNudged`.
- Existing HYR-76 specs stay green after predicate extraction.

## 7. Size and split

Estimate about 640 lines including tests and docs (source about 200, tests about 410, migration/docs about 30). Backend only, athlete-facing email only (no web, no staff). Under the 800 cap: single PR. Optional split if the reviewer asks: S1 schema + kind + messages + notifier (about 220), S2 db + usecase + wiring (about 420, depends on S1).

## 8. Risks

1. Placeholder copy goes live without legal review (same as HYR-76/77).
2. Mild message fatigue: nudge (-14 d) then hold (-12 d) for athletes who ignore it; accepted, content differs.
3. DST: nudge instant can be one hour off local midnight; irrelevant for a nudge.
4. At-most-once loses the nudge on provider failure; HYR-76 is the backstop.

## 9. Out of scope and follow-ups

- F-a: Configurable lead (env or per race) if product wants other than 2 days.
- F-b: Final copy review with HYR-57 F3 / ToS.
- F-c: Web banner on the athlete dashboard for unready payouts before open (HYR-57 F6).
- F-d: Second nudge (e.g. -13 d) if data shows a single one is not enough.
- F-e: Reuse shared predicate in the payout and open dbs (HYR-57 F9).

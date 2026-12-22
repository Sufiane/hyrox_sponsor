# HYR-78: Policy and staff tooling for approved auctions with an unpayable athlete - Design Spec

Status: PROPOSED. Policy was decided by the user before planning; the tooling decisions in section 3 were made by planner judgment (no interactive Q&A). Nothing is implemented.
Ticket: HYR-78 "policy and staff tooling for approved auctions with an unpayable athlete" (HYR-57 follow-up F3, HYR-24 O3).
Date: 2026-12-22.
Plan: `docs/plans/2026-12-22-hyr-78-unpayable-athlete-policy-plan.md`.
Related: HYR-57 (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`), HYR-76 (held-before-open email), HYR-77 (`docs/specs/2026-12-22-hyr-77-payout-reminder-cadence-design.md`, merged on this branch's base), HYR-25 (`payout_stuck`), `StaffSettlementController` (staff endpoint and audit-log precedent).

## 1. Policy (decided)

An auction that is `CLOSED` + `PROOF_APPROVED` whose athlete is not payout-ready:

1. HOLDS the payout. The auction stays `PROOF_APPROVED`, funds stay captured and held, the payout phase keeps skipping it (existing behaviour of `PayoutAuctionsUsecaseDb.findDue`).
2. NEVER auto-refunds. No refund job, no staff refund endpoint, no deadline or forfeiture. (Rationale already in HYR-57 section 3.5: the athlete delivered proof and the bidder got what they paid for, so refunding makes the athlete pay for a Stripe problem.)
3. The athlete is CHASED: automatic reminders (HYR-77, day 1/7/30, already shipped) plus staff tooling to follow up by hand after the automatic reminders run out, or sooner.

This ticket records that policy in docs and ships only the staff tooling. It adds no new automatic behaviour and changes nothing in the payout money path.

## 2. Context (verified in the repo)

- HYR-77 shipped: `NotifyBlockedPayoutsUsecase` (+ db, notifier, messages, schedule) under `src/auctions/usecases/notify-blocked-payouts/`, counter `race_entries.payout_reminders_sent` (max 3), kind `payout_setup_reminder`, shared `NOT_PAYOUT_READY_ATHLETE` in `src/connect/not-payout-ready-athlete.ts`. The blocked-entry predicate (`BLOCKED_ATHLETE`, `blockedApproved`) is currently module-private inside `notify-blocked-payouts.usecase.db.ts`.
- After the third reminder the case is silent except for the `payout_stuck` alert (HYR-25, `updated_at` older than 24 h). Staff can see the alert but have no list of who is blocked, how long, which reminders went out, and no way to contact the athlete from the product.
- Staff endpoints: `@Controller('staff/...')` + `@UseGuards(StaffGuard)` + `@CurrentStaffId()`; usecase-folder controllers exist (`resolve-stuck-settlement/staff-settlement.controller.ts`, module imports `StaffAuthModule`). Staff actions are audit-logged as `<domain>_staff_action action=... staff=<id>` via `Logger.warn`. Lists use a hard cap and `no-store` (`AWAITING_REVIEW_LIMIT = 50`).
- Branch check: `hyr-85` and `bandung/hyrox-82-payout-nudge` both point at the same commit as this branch (`d394ae2`), no divergent commits and no open PRs, so there is no in-flight duplicate. HYR-79/85 scope is unknown to the planner; this spec touches no held-before-open (`SCHEDULED`) state.

## 3. Decisions

### 3.1 Scope: two staff endpoints, backend only
- `GET /staff/blocked-payouts`: list unpayable cases.
- `POST /staff/blocked-payouts/:raceEntryId/nudge`: send the athlete a payout-setup email now.
No staff web UI (follow-up F-a), no staff notes (F-b), no refund tooling (by policy).

### 3.2 Unit is the race entry, not the auction
Reminder state already lives on `race_entries`, the email is per entry, and the athlete fixes one setup for all zones. The list returns one row per blocked race entry with the number of waiting auctions.

### 3.3 List contents (what "blocked" means for staff)
Entry has at least one `CLOSED` + `PROOF_APPROVED` auction with non-null `reviewedAt` and its athlete is NOT payout-ready. Unlike the reminder phase, staff also see banned and email-unverified athletes (money is held either way), flagged so staff know they cannot be emailed. Row fields:
`raceEntryId`, `raceName`, `athlete { id, name, email }`, `connectStatus` (via `connectStatus(...)`), `emailVerified`, `isBanned`, `waitingCount`, `oldestApprovedAt`, `daysWaiting`, `remindersSent` (0..3), `remindersExhausted` (`remindersSent === 3`), `lastStaffNudgeAt`, `lastStaffNudgeBy`, `canNudge`.
Response `{ items, total }`, hard cap 100 items, sorted by `oldestApprovedAt` ascending in the service (oldest first), `Cache-Control: no-store`. Sorting in memory is acceptable because the population is tiny (blocked and approved); the cap plus `total` makes truncation visible. No amounts in the payload (consistent with HYR-77 copy decision; amounts stay in payout tooling).

### 3.4 Nudge behaviour
`POST` with no body, `204` on success. Order of checks, all domain errors with snake_case codes and a warn log with ids:
1. Entry not found or not blocked (no approved unpaid auction or athlete now ready): `NotFoundError('blocked_payout_not_found')`.
2. Athlete banned: `ConflictError('athlete_banned')`.
3. Email unverified: `ConflictError('athlete_email_unverified')`.
4. Last staff nudge within 24 h (`STAFF_NUDGE_COOLDOWN_MILLIS`): `ConflictError('nudge_too_soon')`.
5. Claim: compare-and-set `updateMany` on `payoutLastNudgedAt` (expected previous value) re-checking the blocked predicate; loser gets `nudge_too_soon`. Prevents double-click double-send.
6. Send via the existing `BlockedPayoutsNotifier`. On provider failure, undo the claim (CAS back to the previous values) and throw `ConflictError('nudge_delivery_failed')`, because unlike the cron the staff member can retry and needs to know. Success logs `payout_staff_action action=nudge race_entry=<id> staff=<id>` (no email in logs).

Independent of the automatic cadence: a staff nudge does not touch `payout_reminders_sent`, and works after the cadence is exhausted (the main use case). 24 h cooldown is a code constant like the HYR-77 schedule.

### 3.5 Email copy
Reuse `payoutSetupReminderMessage` content (same `payout_setup_reminder` kind, same deep link, no refund/deadline language, no new `NotificationKind`). Refactor the builder so the body is shared and only the trigger differs: cadence slot (existing, "last automatic reminder" line at slot 3, key `${id}:payout_setup_reminder:${slot}`) versus staff nudge (no "last reminder" line, key `${id}:payout_setup_reminder:staff:${nudgedAtMillis}` so two real nudges are never deduped by the provider but a retried identical claim is). Placeholder copy caveat from HYR-77 still applies.

### 3.6 State: two nullable columns on `race_entries`
`payout_last_nudged_at timestamptz(3) null`, `payout_last_nudged_by text null` (staff id, no FK, same pattern as `verified_by`). One additive migration, no backfill, non-blocking. Only the latest nudge is kept; history is in logs. Rejected: new `payout_nudges` table (history + notes) as overkill for a rare manual action; revisit with notes (F-b).

### 3.7 Structure (hexagonal, small usecase)
New folder `src/auctions/usecases/staff-blocked-payouts/` shaped like `resolve-stuck-settlement`: `staff-blocked-payouts.usecase.ts` (business logic, no ORM), `staff-blocked-payouts.usecase.db.ts` (only Prisma importer), `staff-blocked-payouts.controller.ts`, `dto/`, module importing `StaffAuthModule` and `NotifyBlockedPayoutsModule` (which must now export `BlockedPayoutsNotifier`). A usecase (not a plain module service) because two operations with real rules share a db and live under `auctions`. Call direction controller -> usecase -> usecase db.
Reuse, do not duplicate:
- Extract `BLOCKED_ATHLETE` and `blockedApproved()` from the HYR-77 db into a data-only file `src/auctions/usecases/notify-blocked-payouts/blocked-payout-filters.ts` (no ORM import beyond Prisma types, which are type-only); both dbs import it.
- `BlockedPayoutsNotifier`, `earliest()`, `connectStatus()`, `PAYOUT_REMINDER_SCHEDULE_MILLIS.length` for the exhausted flag.
- The staff listing uses a wider athlete filter (no email/ban restriction), built from `NOT_PAYOUT_READY_ATHLETE`.

### 3.8 Docs
- New runbook section in `docs/runbooks/payment-job-alerts.md` (payout section): the policy (hold, no refund, chase), how to read the list, when to nudge (after day 30 or on request), what to do beyond that (contact the athlete out of band; refunds are not a supported action, escalate to product).
- Add one line to HYR-57 spec F3 pointing here. No ToS change in this ticket (needs legal, F-c).

## 4. Edge cases

| Case | Behaviour |
|---|---|
| Athlete becomes ready between list and nudge | Nudge returns `blocked_payout_not_found`; payout phase pays next tick |
| Athlete ready, auction not yet paid (lease/tick lag) | Not blocked, not listed |
| Banned or unverified athlete | Listed with flags, `canNudge=false`, nudge refused with distinct code |
| Two staff nudge at once | CAS lets one win, other gets `nudge_too_soon` |
| Provider down | Claim reverted, `nudge_delivery_failed`, staff may retry immediately |
| Automatic reminder and staff nudge close in time | Independent, may arrive back to back; acceptable (distinct idempotency keys) |
| More than 100 blocked entries | First 100 oldest-ordered per page cap; `total` shows the rest. Pagination is F-d |
| `reviewedAt` null on a `PROOF_APPROVED` row | Excluded (same as HYR-77); `payout_stuck` still covers it |
| Dispute returns an auction to `PROOF_APPROVED` | Appears with its old `reviewedAt`; list shows it as old |

## 5. Testing
- Unit (nested `describe` per condition): usecase (each refusal code, cooldown boundary, CAS lost, send ok, send failed reverts claim, list maps `canNudge`, `remindersExhausted`, sorting, daysWaiting), controller (guard metadata, no-store, param brand, 204), messages (staff variant: no "last reminder" line, key shape, cadence variant unchanged), notifier (staff method true/false, no email in log), db (where-clause shape, cap, claim and revert).
- Integration (existing throwaway Postgres pattern): list over `NOT_STARTED/INCOMPLETE/RESTRICTED/READY`, banned, unverified, outcome `COMPLETED`/`NO_SALE` excluded, claim CAS and revert, cooldown.
- HYR-77 specs stay green after the filter extraction.

## 6. Size and split
Estimated about 690 lines including tests and docs (source about 230, tests about 410, docs and migration about 50). Under the 800 cap, one PR, one layer (backend), one actor (staff). Suggested commit order inside the PR follows the plan tasks; if review pressure appears, split at Task 4: slice A (migration, extraction, messages, notifier, db, about 330) then slice B (usecase, controller, module, runbook, about 360).

## 7. Risks
1. Staff nudge sends placeholder copy to athletes (same caveat as HYR-77).
2. In-memory sort with a 100 cap hides entries beyond the cap (mitigated by `total`; F-d).
3. Extracting the HYR-77 filter touches merged, tested code; covered by existing specs.
4. Possible overlap with HYR-79/85 is unverified (no branch evidence); they should not touch `PROOF_APPROVED`.

## 8. Out of scope and follow-up tickets
- F-a: Staff web UI for the list and nudge button (web slice, depends on this).
- F-b: Staff follow-up notes / nudge history (table, endpoint).
- F-c: ToS and product copy for "payout held until setup" with legal (HYR-57 F3 wording, HYR-23 style).
- F-d: Pagination and server-side ordering for the list.
- F-e: `payout_stuck` older than 30 d plus counter 3 as a distinct "reminders exhausted" alert (HYR-77 F-c).
- F-f: Per-approval reminder counter reset (HYR-77 F-b).
- Explicitly not planned: auto-refund, staff refund, payout deadline/forfeiture (rejected by policy).

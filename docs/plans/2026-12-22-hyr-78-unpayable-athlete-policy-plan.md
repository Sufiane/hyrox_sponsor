# HYR-78 Unpayable-Athlete Staff Tooling Implementation Plan

> For agentic workers: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax. TDD: write the failing spec first, run it, implement, run again. Tests are vitest (`npm test`, `npm run test:integration`). Commits are Conventional Commits, lowercase imperative.

Goal: ship the HYR-78 policy (hold, no refund, chase) as docs plus two staff endpoints (list blocked payouts, nudge athlete) on top of HYR-77.
Spec: `docs/specs/2026-12-22-hyr-78-unpayable-athlete-policy-design.md`.
Architecture: new usecase folder `src/auctions/usecases/staff-blocked-payouts/` (controller -> usecase -> usecase db), reusing HYR-77 notifier, filters and schedule. Backend only.

## Split and size

One PR, backend only, staff actor only, about 690 lines (cap 800). Optional split if needed: slice A = Tasks 1-4 (about 330 lines, no behaviour change visible), slice B = Tasks 5-8 (about 360 lines, depends on A). Follow-ups are in spec section 8 (web UI, notes, pagination, ToS, alert).

## Conventions to hold (CLAUDE.md)
Explicit return types, no single-letter names, braces + blank line before `if`/`for`/`return`/`throw`, `readonly` constructor params, snake_case error codes with a `Logger.warn` carrying ids at the throw site, branded ids (`RaceEntryId`, `StaffId`, `NormalizedEmail`) cast only in `*.db.ts`, no barrel files, no comments unless a non-obvious why, nested `describe` per condition, numeric separators on 5+ digit literals, no ORM import outside `*.usecase.db.ts`.

## File map

| Action | Path |
|---|---|
| Modify | `prisma/schema.prisma` (RaceEntry: 2 columns) |
| Create | `prisma/migrations/20261222130000_add_race_entry_payout_last_nudged/migration.sql` |
| Create | `src/auctions/usecases/notify-blocked-payouts/blocked-payout-filters.ts` |
| Modify | `src/auctions/usecases/notify-blocked-payouts/notify-blocked-payouts.usecase.db.ts` (import filters) |
| Modify | `src/auctions/usecases/notify-blocked-payouts/blocked-payouts-messages.ts` (+ spec) |
| Modify | `src/auctions/usecases/notify-blocked-payouts/blocked-payouts-notifier.ts` (+ spec) |
| Modify | `src/auctions/usecases/notify-blocked-payouts/notify-blocked-payouts.module.ts` (export notifier) |
| Create | `src/auctions/usecases/staff-blocked-payouts/staff-blocked-payouts.usecase.db.ts` (+ spec, int spec) |
| Create | `src/auctions/usecases/staff-blocked-payouts/staff-blocked-payouts.usecase.ts` (+ spec) |
| Create | `src/auctions/usecases/staff-blocked-payouts/staff-blocked-payouts.controller.ts` (+ spec) |
| Create | `src/auctions/usecases/staff-blocked-payouts/staff-blocked-payouts.module.ts` |
| Modify | `src/auctions/auctions.module.ts` (import new module) |
| Modify | `docs/runbooks/payment-job-alerts.md`, `docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md` (F3 line) |

DTO: reuse `src/races/dto/race-entry-params.dto.ts` (`RaceEntryParamsDto`, branded `raceEntryId`). No new DTO file.

---

## Task 1: Schema and migration (about 15 lines)

- [ ] Add to `RaceEntry` in `prisma/schema.prisma`: `payoutLastNudgedAt DateTime? @map("payout_last_nudged_at") @db.Timestamptz(3)` and `payoutLastNudgedBy String? @map("payout_last_nudged_by")`.
- [ ] Migration SQL, one statement with two `ADD COLUMN` (nullable, no default, no backfill).
- [ ] `npx prisma generate`; `npm run typecheck`.
- [ ] Commit: `feat(payouts): add staff nudge columns to race entries`.

## Task 2: Extract the blocked-entry predicate (about 25 lines)

Behaviour-preserving refactor of merged HYR-77 code.
- [ ] Create `blocked-payout-filters.ts` exporting `BLOCKED_ATHLETE` and `blockedApproved(approvedBefore?: Date): Prisma.AuctionWhereInput` moved verbatim from the HYR-77 db (`import type { Prisma }` only). Also export `STAFF_VISIBLE_ATHLETE = { OR: [...NOT_PAYOUT_READY_ATHLETE] }` for the staff list (no email or ban restriction).
- [ ] HYR-77 db imports them; delete the local copies.
- [ ] Run existing HYR-77 specs: `npx vitest run src/auctions/usecases/notify-blocked-payouts` and the int spec; unchanged and green is the test.
- [ ] Commit: `refactor(payouts): share blocked payout filters`.

## Task 3: Staff variant of the reminder email (about 70 lines incl. tests)

- [ ] Failing specs in `blocked-payouts-messages.spec.ts`, nested by condition:
  - `when sent by the cadence`: existing assertions unchanged (key `<id>:payout_setup_reminder:<slot>`, last-reminder line at slot 3).
  - `when sent by staff`: no "last automatic reminder" line, key `<id>:payout_setup_reminder:staff:<nudgedAtMillis>`, same link, same kind `payout_setup_reminder`, no amounts.
- [ ] Refactor `payoutSetupReminderMessage` so the context carries a `trigger` union `{ kind: 'cadence'; slot: number } | { kind: 'staff'; nudgedAt: Date }`; shared body, trigger decides the optional last line and the key. Update the one existing caller (`BlockedPayoutsNotifier.notifyBlocked`).
- [ ] Failing spec in `blocked-payouts-notifier.spec.ts`: new `notifyStaffNudge(target, daysWaiting, nudgedAt): Promise<boolean>` returns true on send, false on throw, log has class name only (no email). Implement beside `notifyBlocked`, same swallow-and-log shape.
- [ ] Export `BlockedPayoutsNotifier` from `NotifyBlockedPayoutsModule`.
- [ ] Commit: `feat(payouts): add staff nudge email variant`.

## Task 4: Usecase db (about 200 lines incl. specs)

File `staff-blocked-payouts.usecase.db.ts`, the only Prisma importer. Types: `StaffBlockedRow` (entry id, race name, athlete `{ id, name, email, emailVerified: boolean, isBanned, connect fields }`, `remindersSent`, `approvedAt: Date[]`, `lastNudgedAt: Date | null`, `lastNudgedBy: StaffId | null`). Brand ids and email here only.

Methods (explicit return types):
- `listBlocked(limit: number): Promise<{ rows: StaffBlockedRow[]; total: number }>`: `raceEntry.findMany` where `athlete: STAFF_VISIBLE_ATHLETE`, `auctions: { some: blockedApproved() }`, select per above with `auctions: { where: blockedApproved(), select: { sponsorshipProof: { select: { reviewedAt } } } }`, `take: limit`, order by `id`; plus `count` with the same where.
- `findBlocked(id: RaceEntryId): Promise<StaffBlockedRow | null>`: same where plus `id`.
- `claimNudge(id, previous: Date | null, now: Date, by: StaffId): Promise<boolean>`: `updateMany` where `{ id, payoutLastNudgedAt: previous, athlete: BLOCKED_ATHLETE, auctions: { some: blockedApproved() } }`, data `{ payoutLastNudgedAt: now, payoutLastNudgedBy: by }`, returns `count === 1`.
- `revertNudge(id, now: Date, previous: { at: Date | null; by: StaffId | null }): Promise<void>`: `updateMany` where `{ id, payoutLastNudgedAt: now }`, data back to previous.

TDD:
- [ ] Unit spec `staff-blocked-payouts.usecase.db.spec.ts` with a mocked Prisma (existing pattern): where-clause shape per method, `take` passed, null previous uses `null` in where, mapping brands.
- [ ] Int spec `staff-blocked-payouts.usecase.db.int.spec.ts` (copy the harness header from `notify-blocked-payouts.usecase.db.int.spec.ts`; fixtures from `src/testing/fixture-utilities`): nested `describe` for athlete status `NOT_STARTED / INCOMPLETE / RESTRICTED` listed and `READY` not; banned and unverified listed with flags; outcome `COMPLETED` and `NO_SALE` excluded; `claimNudge` wins once and loses on stale `previous`; `claimNudge` loses when athlete became ready; `revertNudge` restores previous values and is a no-op if another nudge landed.
- [ ] Commit: `feat(payouts): add staff blocked payouts db`.

## Task 5: Usecase (about 220 lines incl. spec)

File `staff-blocked-payouts.usecase.ts`, no ORM import. Constants `STAFF_NUDGE_COOLDOWN_MILLIS = 86_400_000`, `BLOCKED_LIST_LIMIT = 100`. Constructor: `db`, `BlockedPayoutsNotifier` (both `private readonly`), `logger`.

- `list(now: Date): Promise<BlockedPayoutList>` returns `{ items, total }`. Maps rows with `connectStatus(...)`, `oldestApprovedAt = earliest(approvedAt)`, `daysWaiting` (floor of days, same arithmetic as the HYR-77 usecase; share via a tiny exported helper in `payout-reminder-schedule.ts` rather than duplicating), `waitingCount`, `remindersSent`, `remindersExhausted = remindersSent >= PAYOUT_REMINDER_SCHEDULE_MILLIS.length`, `lastStaffNudgeAt/By`, `canNudge = emailVerified && !isBanned`. Sort ascending by `oldestApprovedAt`. No amounts.
- `nudge(id: RaceEntryId, staffId: StaffId, now: Date): Promise<void>` runs spec section 3.4 steps 1-6 in order, throwing `NotFoundError('blocked_payout_not_found')`, `ConflictError('athlete_banned' | 'athlete_email_unverified' | 'nudge_too_soon' | 'nudge_delivery_failed')`, each with a `logger.warn` containing ids. Cooldown is `now - lastNudgedAt < STAFF_NUDGE_COOLDOWN_MILLIS` (exactly 24 h allowed). Failed claim throws `nudge_too_soon`. On `notifyStaffNudge` false: `revertNudge`, throw `nudge_delivery_failed`. On success: `logger.warn('payout_staff_action action=nudge race_entry=<id> staff=<staffId>')`.

TDD in `staff-blocked-payouts.usecase.spec.ts` (mock db and notifier), nested describes:
- [ ] `list`: `when there are no blocked entries`, `when entries have different ages` (sorted), `when reminders are exhausted`, `when athlete is banned or unverified` (`canNudge` false), `when connect status differs` (maps status).
- [ ] `nudge`: `when the entry is not blocked`, `when the athlete is banned`, `when the email is unverified`, `when the last nudge was under 24 h ago`, `when the last nudge was exactly 24 h ago` (allowed), `when the claim is lost`, `when the email is delivered` (claim args, notifier args, audit log, no revert), `when delivery fails` (reverts with the previous values, throws).
- [ ] Commit: `feat(payouts): add staff blocked payouts usecase`.

## Task 6: Controller and module wiring (about 110 lines incl. spec)

- [ ] `staff-blocked-payouts.controller.ts`: `@Controller('staff/blocked-payouts')`, `@UseGuards(StaffGuard)`. `@Get()` + `@Header('Cache-Control', 'no-store')` calls `usecase.list(new Date())`. `@Post(':raceEntryId/nudge')` + `@HttpCode(204)` takes `@CurrentStaffId()`, `@Param() RaceEntryParamsDto`, calls `usecase.nudge(params.raceEntryId, staffId, new Date())`.
- [ ] Spec mirroring `staff-settlement.controller.spec.ts`: guard metadata present, no-store header metadata, 204 code, delegates with branded id and staff id.
- [ ] `staff-blocked-payouts.module.ts`: imports `StaffAuthModule`, `NotifyBlockedPayoutsModule`; controllers and providers (`StaffBlockedPayoutsUsecase`, `StaffBlockedPayoutsUsecaseDb`). Register in `AuctionsModule`.
- [ ] Run `npm run lint:arch` (dependency-cruiser: usecase must not import Prisma, other usecase folders only via modules/data files) and fix findings.
- [ ] Commit: `feat(payouts): add staff blocked payouts endpoints`.

## Task 7: Docs (about 60 lines)

- [ ] `docs/runbooks/payment-job-alerts.md` payout section: add the policy paragraph (hold, no auto-refund, no refund tool, chase), `GET /staff/blocked-payouts` field guide (what `remindersExhausted`, `canNudge`, `connectStatus` mean), nudge usage (24 h cooldown, error codes and what staff do for each, unverified or banned athletes need out-of-band contact), and "after a nudge fails twice check provider status".
- [ ] HYR-57 spec F3 line: append "Policy decided in HYR-78 (hold and chase, no refund); see its spec."
- [ ] Commit: `docs(payouts): record unpayable athlete policy and staff runbook`.

## Task 8: Full verification (builder runs; qa-verifier re-runs)

- [ ] `npm run verify:fast`, `npm run test:integration` (Postgres reachable), `npx prisma migrate diff` shows no drift for the new migration.
- [ ] Manual smoke note for PR description: seed a blocked entry, `GET /staff/blocked-payouts`, `POST .../nudge` twice (second returns `nudge_too_soon`).
- [ ] Stage and stop; user reviews with `/crit` before committing/pushing. Branch name must be `hyr-78` (already). PR title `feat(payouts): staff tooling for approved auctions with an unpayable athlete`.

## Self-review against the spec
- Policy: documented (Task 7), no auto-refund code anywhere, payout path untouched.
- Reuse: HYR-77 filters (Task 2), notifier (Task 3), schedule helpers (Task 5), `RaceEntryParamsDto`, `StaffGuard`, `connectStatus`.
- Error codes and edge-case table in spec section 4 each map to a test in Tasks 4-5.
- Open questions for the user: see report (cooldown length, 100 cap, banned/unverified visibility, `nudge_delivery_failed` status mapping).

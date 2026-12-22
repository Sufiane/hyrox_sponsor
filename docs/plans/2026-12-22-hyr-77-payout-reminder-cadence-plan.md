# HYR-77 Payout Reminder Cadence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Email an athlete at day 1, 7 and 30 after their proof is approved while payouts are blocked, until they are payout-ready, banned, or nothing is owed.

**Architecture:** New usecase `NotifyBlockedPayoutsUsecase` (own db, notifier, messages, module) mirroring HYR-76's `notify-held-auctions`. State is one counter `race_entries.payout_reminders_sent`; claim is a compare-and-set that jumps to the elapsed slot. Runs as a new guarded tick phase after the payout phase. Payout money path untouched.

**Tech Stack:** NestJS 12, ESM, Prisma 6, Vitest, Postgres (throwaway DB for `*.int.spec.ts`).

**Spec:** `docs/specs/2026-12-22-hyr-77-payout-reminder-cadence-design.md`

## Global Constraints

- Work on a branch stacked on `hyr-76`. Branch name `hyr-77` (zero-padded rule: `hyr-77`). Rename before pushing, never after a PR exists.
- Conventional commits, lowercase imperative. Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before the first commit of implementation work (user rule); do not push without go-ahead.
- Hexagonal split: `*.usecase.ts` has no Prisma import; only `*.usecase.db.ts` imports `PrismaService`. Call direction service -> usecase -> its db. Register both as providers.
- Explicit return types everywhere; no single-letter names (except `i` in indexed loops); no inline `if`; blank line before `if/for/while/return/throw`; `readonly` constructor params; numeric separators on literals of 5+ digits; no barrel files; no comments unless a non-obvious why.
- Error/log codes snake_case; logs never contain email addresses (class names only).
- Tests: nested `describe` per condition (`when ...`), short `it` titles stating outcome, shared setup in that describe's `beforeEach`.
- No new dependency, no new env var, no feature flag. Reuse `WEB_BASE_URL`.
- Cadence constants: day 1, 7, 30 after earliest blocked approval, max 3 reminders.
- Copy is placeholder; no refund, deadline or forfeiture wording; no amounts.
- Run integration specs the way HYR-76's `*.int.spec.ts` do (check `package.json` scripts and `docs/runbooks` for the throwaway Postgres command, port 5435 clash note).

## Ticket split (read first)

| Slice | PR | Tasks | Est. lines | Depends on |
|---|---|---|---|---|
| A | `feat(payouts): add blocked payout reminder usecase` | 1-6 | about 560 | branch `hyr-76` |
| B | `feat(payouts): run payout reminders in auction tick` | 7-8 | about 200 | A |

Total about 760 (cap 800 per PR, each slice well under). Backend only, one actor (athlete email), no web.

## File Structure

- Modify `prisma/schema.prisma`: `RaceEntry.payoutRemindersSent`.
- Create `prisma/migrations/20261222120000_add_race_entry_payout_reminders_sent/migration.sql`.
- Create `src/connect/not-payout-ready-athlete.ts` (+ `.spec.ts` int proof in the db int spec).
- Modify `src/auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db.ts`: import the shared constant instead of the local one.
- Modify `src/notifications/notifier.ts`: add kind.
- Create under `src/auctions/usecases/notify-blocked-payouts/`: `payout-reminder-schedule.ts`, `blocked-payouts-messages.ts`, `blocked-payouts-notifier.ts`, `notify-blocked-payouts.usecase.db.ts`, `notify-blocked-payouts.usecase.ts`, `notify-blocked-payouts.module.ts` and a `.spec.ts` for each, plus `notify-blocked-payouts.usecase.db.int.spec.ts`.
- Modify (slice B) `src/auctions/auction.service.ts`, `src/auctions/auctions.module.ts`, `src/auctions/auction-scheduler.task.ts` and their specs; create `src/auctions/usecases/notify-blocked-payouts/notify-blocked-payouts-tick.int.spec.ts`; modify `docs/runbooks/payment-job-alerts.md`.

---

## Slice A

### Task 1: Schema, migration, notification kind

**Files:**
- Modify: `prisma/schema.prisma` (RaceEntry, next to `payoutHoldNotifiedAt`)
- Create: `prisma/migrations/20261222120000_add_race_entry_payout_reminders_sent/migration.sql`
- Modify: `src/notifications/notifier.ts`

**Interfaces:**
- Produces: Prisma field `RaceEntry.payoutRemindersSent: number` (default 0); `NotificationKind` includes `'payout_setup_reminder'`.

- [ ] **Step 1: Add the field**

```prisma
  payoutRemindersSent         Int                         @default(0) @map("payout_reminders_sent")
```

- [ ] **Step 2: Write the migration**

```sql
ALTER TABLE "race_entries" ADD COLUMN "payout_reminders_sent" INTEGER NOT NULL DEFAULT 0;
```

Check the table name against the HYR-76 migration (`prisma/migrations/*payout_hold*`) and copy its quoting style.

- [ ] **Step 3: Add the kind** after `'auction_waiting_for_payouts'` in `src/notifications/notifier.ts`: `| 'payout_setup_reminder'`.

- [ ] **Step 4: Generate and typecheck**

Run: `npx prisma generate && npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <throwaway url> --exit-code` then `npx tsc --noEmit`
Expected: no diff (exit 0), no type errors.

- [ ] **Step 5: Commit** `feat(payouts): add race entry payout reminder counter`

### Task 2: Shared not-payout-ready constant

**Files:**
- Create: `src/connect/not-payout-ready-athlete.ts`
- Modify: `src/auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db.ts` (remove local `NOT_PAYOUT_READY`, import)
- Test: existing `notify-held-auctions.usecase.db.int.spec.ts` (equivalence proof stays green)

**Interfaces:**
- Produces: `export const NOT_PAYOUT_READY_ATHLETE` (readonly array of three single-key `where` objects: account id null, details not submitted, payouts not enabled), identical to HYR-76's local value.

- [ ] **Step 1: Create the file** with a one-line comment: `// Complement of PAYOUT_READY_ATHLETE; must stay equivalent to connectStatus(...) !== 'READY'; proven by notify-blocked-payouts.usecase.db.int.spec.ts.` Body `export const NOT_PAYOUT_READY_ATHLETE = [{ stripeConnectAccountId: null }, { stripeConnectDetailsSubmitted: false }, { stripeConnectPayoutsEnabled: false }] as const;`
- [ ] **Step 2:** In the HYR-76 db, delete the local constant and `import { NOT_PAYOUT_READY_ATHLETE } from '../../../connect/not-payout-ready-athlete';`; spread it where `OR: NOT_PAYOUT_READY` was (`OR: [...NOT_PAYOUT_READY_ATHLETE]` if Prisma rejects a readonly array).
- [ ] **Step 3: Run** `npx vitest run src/auctions/usecases/notify-held-auctions` (unit and int). Expected: PASS, unchanged.
- [ ] **Step 4: Commit** `refactor(connect): share not payout ready athlete predicate`

### Task 3: Schedule helper (pure)

**Files:**
- Create: `src/auctions/usecases/notify-blocked-payouts/payout-reminder-schedule.ts`
- Test: `src/auctions/usecases/notify-blocked-payouts/payout-reminder-schedule.spec.ts`

**Interfaces:**
- Produces:
  - `export const PAYOUT_REMINDER_SCHEDULE_MILLIS: readonly [86_400_000, 604_800_000, 2_592_000_000]`
  - `export function elapsedSlots(anchor: Date, now: Date): number` (count of offsets `<= now - anchor`, 0..3)
  - `export function dueSlot(anchor: Date, now: Date, sent: number): number | null` (elapsed slots if greater than `sent`, else `null`)
  - `export function earliest(dates: readonly Date[]): Date | null`

- [ ] **Step 1: Write failing tests** (nested describes), anchor `T0`:

```ts
describe('dueSlot', () => {
  describe('when less than one day has passed', () => {
    it('returns null', () => { expect(dueSlot(T0, plus(T0, DAY - 1), 0)).toBeNull(); });
  });
  describe('when exactly one day has passed and nothing was sent', () => {
    it('returns slot 1', () => { expect(dueSlot(T0, plus(T0, DAY), 0)).toBe(1); });
  });
  describe('when slot 1 was already sent and day 7 is not reached', () => {
    it('returns null', () => { expect(dueSlot(T0, plus(T0, 6 * DAY), 1)).toBeNull(); });
  });
  describe('when the ticks were down and day 8 is reached with nothing sent', () => {
    it('jumps to slot 2', () => { expect(dueSlot(T0, plus(T0, 8 * DAY), 0)).toBe(2); });
  });
  describe('when day 30 is reached with two sent', () => {
    it('returns slot 3', () => { expect(dueSlot(T0, plus(T0, 30 * DAY), 2)).toBe(3); });
  });
  describe('when three were already sent', () => {
    it('returns null however late it is', () => { expect(dueSlot(T0, plus(T0, 90 * DAY), 3)).toBeNull(); });
  });
});
describe('earliest', () => {
  describe('when the list is empty', () => { it('returns null', () => { expect(earliest([])).toBeNull(); }); });
  describe('when there are several dates', () => { it('returns the oldest', () => { /* assert min */ }); });
});
```

with `DAY = 86_400_000` and `plus(date, millis)` defined in the spec file.

- [ ] **Step 2: Run** `npx vitest run .../payout-reminder-schedule.spec.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the three functions per the interfaces (loop over the schedule array; `dueSlot` returns `slots > sent ? slots : null`).
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(payouts): add payout reminder schedule helper`

### Task 4: Message builder and notifier

**Files:**
- Create: `blocked-payouts-messages.ts`, `blocked-payouts-notifier.ts` in the usecase folder
- Test: `blocked-payouts-messages.spec.ts`, `blocked-payouts-notifier.spec.ts`

**Interfaces:**
- Consumes: `OutboundMessage` (`src/notifications/notifier.ts`), `RaceEntryId`, `NormalizedEmail`, `Notifier`, `ConfigService<EnvironmentVariables, true>` (as in HYR-76 `held-auctions-notifier.ts`).
- Produces:
  - `export type BlockedPayoutsContext = { raceEntryId: RaceEntryId; raceName: string; athleteName: string; athleteEmail: NormalizedEmail; webBaseUrl: string; waitingCount: number; daysWaiting: number; slot: number }`
  - `export function payoutSetupReminderMessage(context: BlockedPayoutsContext): OutboundMessage` with `kind: 'payout_setup_reminder'`, `idempotencyKey: \`${raceEntryId}:payout_setup_reminder:${slot}\``, subject `Set up payouts to receive your sponsorship payout for ${raceName}`, text: greeting, "N approved sponsorship(s) for <race> are waiting for payout; approved <days> days ago", "Set up or fix payouts here: <webBaseUrl>/account/payouts", "If you have already done this, you can ignore this email.", on `slot === 3` also "This is the last automatic reminder.", then `Reference: <raceEntryId>`. Singular/plural handled for count 1.
  - `export type BlockedTarget = { raceEntryId: RaceEntryId; raceName: string; athlete: { name: string; email: NormalizedEmail }; sent: number; approvedAt: readonly Date[]; waitingCount: number }` (define it in the db file in Task 5 and import the type here; to keep task order, define it here first in the notifier file and have the db import it, same direction as HYR-76's `HeldTarget`).
  - `class BlockedPayoutsNotifier { notifyBlocked(target: BlockedTarget, slot: number, daysWaiting: number): Promise<boolean> }` swallowing errors, `logger.warn` with class name only, returns `true` on send.

- [ ] **Step 1: Write failing tests.** Messages: when slot is 1 (no last-reminder line, key ends `:1`), when slot is 3 (has last-reminder line), when count is 1 vs 2 (singular/plural), always contains `/account/payouts` link and `Reference:`, never contains `$` or "refund". Notifier: when send resolves returns true and passes the built message; when send rejects returns false and the logged warning contains the error class but not the email.
- [ ] **Step 2: Run both specs.** Expected: FAIL.
- [ ] **Step 3: Implement** both files modelled on `src/auctions/usecases/notify-held-auctions/held-auctions-messages.ts` and `held-auctions-notifier.ts` (git show hyr-76 if not yet in the working tree).
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(payouts): add payout setup reminder message and notifier`

### Task 5: Usecase db

**Files:**
- Create: `notify-blocked-payouts.usecase.db.ts`
- Test: `notify-blocked-payouts.usecase.db.spec.ts` (mocked Prisma, where-clause shape), `notify-blocked-payouts.usecase.db.int.spec.ts`

**Interfaces:**
- Consumes: `NOT_PAYOUT_READY_ATHLETE`, `PAYOUT_REMINDER_SCHEDULE_MILLIS`, `BlockedTarget`, `raceEntryId`, `normalizeEmail`, `PrismaService`.
- Produces:
  - `findDue(now: Date, after: RaceEntryId | null, limit: number): Promise<BlockedTarget[]>`
  - `claim(id: RaceEntryId, expectedSent: number, newSent: number): Promise<boolean>`

Shape (sketch of the fixed parts, builders live in the file):

```ts
const BLOCKED_ATHLETE = { isBanned: false, emailVerifiedAt: { not: null }, OR: [...NOT_PAYOUT_READY_ATHLETE] };

function blockedApproved(approvedBefore?: Date): Prisma.AuctionWhereInput {
  return {
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    sponsorshipProof: { reviewedAt: approvedBefore === undefined ? { not: null } : { lte: approvedBefore } },
  };
}
```

`findDue` where: `verificationStatus` not required (approved implies verified); `athlete: BLOCKED_ATHLETE`; `OR: PAYOUT_REMINDER_SCHEDULE_MILLIS.map((offset, sent) => ({ payoutRemindersSent: sent, auctions: { some: blockedApproved(new Date(now.getTime() - offset)) } }))`; cursor `id: { gt: after }`; `orderBy id asc`; `take limit`; select `id`, `payoutRemindersSent`, `race.name`, `athlete { name email }`, `auctions: { where: blockedApproved(), select: { sponsorshipProof: { select: { reviewedAt: true } } } }`. Map to `BlockedTarget` (`approvedAt` = non-null `reviewedAt`s, `waitingCount` = `approvedAt.length`).

`claim`: `updateMany({ where: { id, payoutRemindersSent: expectedSent, athlete: BLOCKED_ATHLETE, auctions: { some: blockedApproved() } }, data: { payoutRemindersSent: newSent } })`, returns `count === 1`.

- [ ] **Step 1: Write failing unit spec** asserting the exact `where` for `findDue` (three OR branches with `sent` 0, 1, 2 and thresholds `now - 1 d / 7 d / 30 d`), cursor present/absent, and the `claim` where/data.
- [ ] **Step 2: Write failing int spec** (throwaway Postgres; use fixtures from `src/testing/fixture-utilities.ts`, `createPayoutReadyAthlete` for ready cases). Cases, each its own `describe`:
  - connect status table `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED` returned; `READY` not returned (also proves equivalence with `connectStatus`).
  - banned not returned; unverified email not returned.
  - auction outcome `COMPLETED`, `AWAITING_PROOF`, `NO_SALE` not returned (status/outcome combos as the enum allows).
  - not due: approved 23 h ago, sent 0 not returned; 25 h ago returned; sent 1 and 6 d ago not returned; 8 d ago returned; sent 3 never returned.
  - two zones approved on different days: one row, `approvedAt` has both dates, `waitingCount` 2.
  - cursor paging with `limit` 1.
  - `claim`: wins once, second call with same expected loses; loses when athlete became ready; loses when auction moved to `COMPLETED`; sets the counter to the supplied `newSent` (jump 0 -> 2).
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement the db.** Expected after: PASS (unit and int).
- [ ] **Step 5: Commit** `feat(payouts): add blocked payout reminder queries`

### Task 6: Usecase and module

**Files:**
- Create: `notify-blocked-payouts.usecase.ts`, `notify-blocked-payouts.module.ts`
- Test: `notify-blocked-payouts.usecase.spec.ts`

**Interfaces:**
- Consumes: Task 3 helpers, Task 4 notifier, Task 5 db, `processInBatches` (`src/auctions/process-in-batches.ts`).
- Produces: `NotifyBlockedPayoutsUsecase.execute(now: Date): Promise<number>` (count of successful sends); `NotifyBlockedPayoutsModule` exporting the usecase, importing `NotificationsModule`, providing usecase, db, notifier.

Per-target logic (private `notifyOne(target, now): Promise<number>`): `anchor = earliest(target.approvedAt)`; null -> 0; `slot = dueSlot(anchor, now, target.sent)`; null -> 0; `claimed = await db.claim(id, target.sent, slot)`; false -> 0; `daysWaiting = Math.floor((now - anchor) / 86_400_000)`; `sent = await notifier.notifyBlocked(target, slot, daysWaiting)`; return 1 or 0. Whole body in try/catch logging `Race entry ${id} payout reminder deferred: <message>` via `Logger.error`, returning 0.

- [ ] **Step 1: Write failing spec** (mocked db and notifier), describes: when no targets (0, no claim); when target is not due (no claim); when due and claim wins (claim called with `(id, sent, slot)`, notifier called with slot and days, returns 1); when claim is lost (no send, 0); when send fails (notifier returns false, returns 0, claim was still made); when the db throws for one target (others still processed); when `approvedAt` is empty (skipped).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** usecase (model on `notify-held-auctions.usecase.ts`) and module.
- [ ] **Step 4: Run** `npx vitest run src/auctions/usecases/notify-blocked-payouts` and `npx tsc --noEmit` and `npm run lint`. Expected: PASS.
- [ ] **Step 5: Stage and stop for `/crit`**, then commit `feat(payouts): add blocked payout reminder usecase` once approved.

---

## Slice B

### Task 7: Wire into the tick

**Files:**
- Modify: `src/auctions/auctions.module.ts` (import `NotifyBlockedPayoutsModule`)
- Modify: `src/auctions/auction.service.ts` (+ `auction.service.spec.ts`)
- Modify: `src/auctions/auction-scheduler.task.ts` (+ spec)

**Interfaces:**
- Consumes: `NotifyBlockedPayoutsUsecase.execute(now: Date): Promise<number>`.
- Produces: tick result field `payoutRemindersSent: number`.

- [ ] **Step 1: Write failing service spec** describes: when the phase returns 2 (`payoutRemindersSent` is 2 in the result); when the usecase throws (result is 0 and other totals unaffected, via `guarded('notify_blocked_payouts', ..., 0)`); when the payout phase runs (the reminder phase is invoked after it resolved, assert call order).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `runLifecycleTick`, after the `Promise.all` block that contains the payout phase, add `const payoutRemindersSent = await this.guarded('notify_blocked_payouts', () => this.notifyBlockedPayouts.execute(now), 0);`, inject the usecase, add the field to the result type and object. Add `payoutRemindersSent=${result.payoutRemindersSent}` to the log line in `auction-scheduler.task.ts` and update its spec expectation.
- [ ] **Step 4: Run** `npx vitest run src/auctions`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payouts): run payout reminders in auction tick`

### Task 8: Tick integration spec and runbook

**Files:**
- Create: `src/auctions/usecases/notify-blocked-payouts/notify-blocked-payouts-tick.int.spec.ts`
- Modify: `docs/runbooks/payment-job-alerts.md` (payout section, step 5 area)

- [ ] **Step 1: Write the int spec** using the pattern of HYR-76 `notify-then-open.int.spec.ts` with a fake `Notifier` recording messages and a controllable clock. Describes: when a blocked approved auction is 1 day old (one email, `payout_setup_reminder`, key `...:1`); when the tick runs again the same day (no second email); when day 8 is reached (one email, key `...:2`, counter 2); when the athlete becomes payout-ready before the next tick and the payout phase pays out (no email, auction `COMPLETED`); when the athlete is banned (no email); when the notifier throws (no crash, counter still advanced, tick result 0); when the athlete verifies email late (one catch-up email for the elapsed slot).
- [ ] **Step 2: Run.** Expected: FAIL before wiring is exercised, PASS after Task 7 is in place; fix any ordering issue found.
- [ ] **Step 3: Update runbook** (about 6 lines) under "Payout (`payout_stuck`...)": athletes with blocked payouts get reminder emails at day 1, 7, 30 after approval (kind `payout_setup_reminder`, counter `race_entries.payout_reminders_sent`); a `payout_stuck` auction older than 30 days has exhausted reminders and needs staff to contact the athlete; to resend manually, set the counter to a lower value for that race entry.
- [ ] **Step 4: Full verification** `npm run lint && npx tsc --noEmit && npx vitest run && <int spec command>`. Expected: all green.
- [ ] **Step 5: Stage and stop for `/crit`**, commit `test(payouts): cover payout reminder tick end to end` after approval.

---

## Self-review

- Spec coverage: 3.2 cadence (Task 3), 3.3 state (Task 1), 3.4 slot/claim (Tasks 3, 5, 6), 3.5 stop conditions (Task 5 predicate, Task 8 cases), 3.6 phase (Task 7), 3.7 shared constant (Task 2), 3.8 copy (Task 4), 3.9 stacking (Global Constraints), runbook (Task 8).
- Types: `BlockedTarget`, `dueSlot`, `earliest`, `claim(id, expectedSent, newSent)`, `notifyBlocked(target, slot, daysWaiting)`, `payoutRemindersSent` are used consistently across tasks 3-8.
- Open at execution: confirm `Auction.sponsorshipProof` relation name and whether Prisma accepts a readonly array in `OR`; adjust spread if needed.

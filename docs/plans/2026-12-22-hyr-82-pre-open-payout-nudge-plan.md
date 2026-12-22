# HYR-82 Pre-Open Payout Nudge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox syntax. TDD: failing test, minimal code, pass, stage. Do not commit; stage and stop for `/crit` (user rule). Conventional commits once approved (`feat(auctions): ...`).

**Goal:** Email a not-payout-ready athlete once, two days before their auctions open (race day -14), so the HYR-57 gate rarely bites.

**Architecture:** New `NotifyPreOpenPayoutsUsecase` (own db, notifier, messages, module), guarded tick phase after `materialize` in `AuctionService.materializeThenOpen`. Dedupe via new nullable `RaceEntry.payoutPreOpenNudgedAt`, CAS claim then send (at-most-once, as HYR-76). Qualification derived from `SCHEDULED` auctions with `openAt` in `(now, now + 48 h]`.

**Tech Stack:** NestJS, Prisma 6, Vitest, vitest-mock-extended, Postgres int specs (port 5435).

**Spec:** `docs/specs/2026-12-22-hyr-82-pre-open-payout-nudge-design.md` (decisions 3.1 to 3.9).

## Global Constraints

- Hexagonal split: usecase, notifier, messages never import Prisma; only `notify-pre-open-payouts.usecase.db.ts` does. Branded casts only there (`raceEntryId` from `src/common/ids.ts`, `normalizeEmail` from `src/common/email.ts`).
- Explicit return types everywhere; no single-letter names; no inline `if`; blank line before `if/for/return/throw`; numeric separators on 5+ digit literals; no `!!`; no barrel files; `readonly` ctor params; no comments unless the why is non-obvious; snake_case error codes (none new expected).
- Tests: nested `describe` per condition (`when ...`), short outcome-only `it` titles.
- No new dependency, env var, endpoint, DTO or web change.
- Exact strings: kind `payout_setup_nudge`; link `${WEB_BASE_URL}/account/payouts`; idempotency key `${raceEntryId}:payout_setup_nudge`; column `payout_pre_open_nudged_at`; tick field `preOpenNudged`.
- Mirror files in `src/auctions/usecases/notify-held-auctions/` (HYR-76) for structure, naming and test style.

## Ticket split (PR budget 800)

Backend only, athlete actor only, about 640 lines total. One PR, under the cap. Optional split only if asked: S1 (Tasks 1 to 4, about 220) then S2 (Tasks 5 to 8, about 420, depends on S1). No web slice. Follow-ups are in spec section 9, not in this PR.

| Task | Content | Est. lines |
|---|---|---|
| 1 | Schema, migration, notification kind | 15 |
| 2 | Window constant | 20 |
| 3 | Shared unready-notifiable predicate (+ HYR-76 db import) | 30 |
| 4 | Messages + notifier (+ specs) | 140 |
| 5 | Usecase db (+ unit spec + int spec) | 210 |
| 6 | Usecase (+ spec) | 100 |
| 7 | Module, service/scheduler wiring (+ specs) | 70 |
| 8 | Tick int spec, runbook | 55 |

---

### Task 1: Schema, migration, kind

Files: `prisma/schema.prisma`, new `prisma/migrations/20261222140000_add_race_entry_payout_pre_open_nudged_at/migration.sql`, `src/notifications/notifier.ts`.

- [ ] Add `payoutPreOpenNudgedAt DateTime? @map("payout_pre_open_nudged_at") @db.Timestamptz(3)` on `RaceEntry`, next to `payoutHoldNotifiedAt`.
- [ ] Migration: single `ALTER TABLE "race_entries" ADD COLUMN "payout_pre_open_nudged_at" TIMESTAMPTZ(3);` (match style of `20261222100000_add_race_entry_payout_hold_notified_at`).
- [ ] Add `'payout_setup_nudge'` to `NotificationKind`.
- [ ] Run `prisma migrate dev` / `prisma generate` per repo scripts; confirm `tsc` passes. Stage.

### Task 2: Window constant

Files: `src/auctions/auction-window.ts`, `src/auctions/auction-window.spec.ts`.

- [ ] Failing spec: constant `PRE_OPEN_NUDGE_LEAD_DAYS` equals 2 and exported millis constant equals 172_800_000 (only if a millis export is added; keep to one export if possible).
- [ ] Add `PRE_OPEN_NUDGE_LEAD_DAYS = 2` (plus millis const derived from existing `MILLIS_PER_DAY`, no duplicate literal). Stage.

### Task 3: Shared predicate

Files: new `src/connect/unready-notifiable-athlete.ts`, edit `src/auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db.ts`.

- [ ] Export `UNREADY_NOTIFIABLE_ATHLETE = { isBanned: false, emailVerifiedAt: { not: null }, OR: [...NOT_PAYOUT_READY_ATHLETE] }` (data-only, same shape as current local `HELD_ATHLETE`).
- [ ] Replace local `HELD_ATHLETE` in HYR-76 db with the import. Run existing HYR-76 db unit and int specs: unchanged and green (this is the regression test). Stage.

### Task 4: Messages and notifier

Files: `src/auctions/usecases/notify-pre-open-payouts/pre-open-payouts-messages.ts` (+spec), `pre-open-payouts-notifier.ts` (+spec).

- [ ] Messages spec (failing): subject contains race name; body has link and `Reference: <id>`; `kind` and `idempotencyKey` exact; describe `when 3 days remain` -> "about 3 days"; `when under 1 day remains` -> "about 1 day" (minimum 1); body has no amounts, refund or deadline wording.
- [ ] Implement pure `payoutSetupNudgeMessage(context)` with context `{ raceEntryId, raceName, athleteName, athleteEmail, webBaseUrl, daysUntilOpen }`.
- [ ] Notifier spec (failing): `notifyPreOpen(target, now)` returns true on send; returns false when `Notifier.send` throws, logs `warn` with error class only (no email, no message text); computes `daysUntilOpen` as `max(1, ceil((target.opensAt - now) / day))` -> test via captured message.
- [ ] Implement `PreOpenPayoutsNotifier` (swallow, class-only log) and export type `PreOpenTarget = { raceEntryId; raceName; athlete: { name; email: NormalizedEmail }; opensAt: Date }`. Stage.

### Task 5: Usecase db

Files: `notify-pre-open-payouts.usecase.db.ts`, `.spec.ts` (mock prisma), `.int.spec.ts` (throwaway Postgres).

Interface (fixed):
- `findDue(now: Date, after: RaceEntryId | null, limit: number): Promise<PreOpenTarget[]>`
- `claim(id: RaceEntryId, now: Date): Promise<boolean>`

Shared where (find and claim): `verificationStatus: 'VERIFIED'`, `payoutPreOpenNudgedAt: null`, `athlete: UNREADY_NOTIFIABLE_ATHLETE`, `auctions: { some: { status: 'SCHEDULED', openAt: { gt: now, lte: now + lead } } }`; find adds cursor `id > after`, `orderBy id asc`, `take limit`, selects race name, athlete name/email, and `auctions` filtered by the same window ordered `openAt asc` `take 1` (select `openAt`). Claim is `updateMany` with the same where plus `id`, data `payoutPreOpenNudgedAt: now`, returns `count === 1`.

- [ ] Unit spec (failing) for exact where/select/orderBy/take shape, branded mapping (email normalized, id branded), `opensAt` from the earliest window auction, claim true on count 1 and false on 0.
- [ ] Int spec (failing) over: statuses `NOT_STARTED / INCOMPLETE / RESTRICTED` returned, `READY` not; banned not; email unverified not; entry `PENDING`/`REJECTED` not; `openAt` = now + 47 h returned, now + 49 h not, exactly now not, in the past not; auction `OPEN`/`CLOSED` not; already nudged not; claim wins once then loses; claim loses when athlete became ready; cursor paging with `after`. Equivalence guard: `UNREADY_NOTIFIABLE_ATHLETE` agrees with `connectStatus(...) !== 'READY'` over the four statuses (reuse the HYR-76 int pattern).
- [ ] Implement db. Stage.

### Task 6: Usecase

Files: `notify-pre-open-payouts.usecase.ts`, `.spec.ts`.

- [ ] Spec (failing), nested describes: `when no athletes are due` -> 0, notifier not called; `when a target is due` -> claim then notify, returns 1; `when the claim is lost` -> no notify, 0; `when the notifier reports failure` -> 0 (claim already taken, at-most-once); `when claim throws for one target` -> logged via error, next target still processed; `when several pages` -> cursor passes last id through `processInBatches` (mirror HYR-76 usecase spec).
- [ ] Implement `execute(now): Promise<number>` using `processInBatches`, private `notifyOne`; logger error text mirrors HYR-76 but says "pre-open nudge deferred". Stage.

### Task 7: Module and wiring

Files: `notify-pre-open-payouts.module.ts`, `src/auctions/auctions.module.ts`, `src/auctions/auction.service.ts`, `src/auctions/auction-scheduler.task.ts`, `auction.service.spec.ts`, `auction-scheduler.task.spec.ts`.

- [ ] Module: imports `NotificationsModule`, providers usecase + db + notifier, exports usecase. Import in `AuctionsModule`.
- [ ] Specs (failing): `materializeThenOpen` calls phases in order materialize, notify_pre_open, open, notify_held; result carries `preOpenNudged`; `when notify_pre_open throws` -> fallback 0, open still runs, tick result `preOpenNudged: 0`. Scheduler spec: `emptyResult` gains `preOpenNudged: 0`; log line contains `preOpenNudged=N`.
- [ ] Implement: inject usecase in `AuctionService`; extend `LifecycleTickResult` and `materializeThenOpen` return; append `preOpenNudged=${...}` to the log. Update every existing `LifecycleTickResult` fixture literal in specs. Stage.

### Task 8: Tick int spec and runbook

Files: `src/auctions/usecases/notify-pre-open-payouts/notify-pre-open-payouts-tick.int.spec.ts` (pattern: `notify-held-auctions/notify-then-open.int.spec.ts`), `docs/runbooks/payment-job-alerts.md`.

- [ ] Int spec (failing): scheduled auction opening in 40 h, athlete not ready, verified email -> tick 1 sends exactly one `payout_setup_nudge` with expected key; tick 2 sends none; athlete made ready before tick -> none; then advance `now` past `openAt` with athlete still not ready -> HYR-76 hold email still sent (independence) and no second nudge.
- [ ] Runbook: one line under the HYR-76/77 notes: pre-open nudge at `openAt - 2 d`, column `payout_pre_open_nudged_at`, log field `preOpenNudged`, no alert.
- [ ] Run full verification (below). Stage and stop for `/crit`. Do not commit.

## Verification (qa-verifier)

`npm run lint`, `npm run typecheck`, unit suite, int suite against Postgres 5435, `prisma migrate` applies cleanly on a fresh DB, then diff review for: no Prisma import outside the usecase db, no new `index.ts`, return types explicit, HYR-76/77 specs untouched but green.

## PR notes

- Placeholder email copy, no legal review (same as HYR-76/77). Mention in the PR description.
- Existing entries inside the 48 h window at deploy get one nudge on first tick (intended).
- Conventional commit: `feat(auctions): nudge athletes to set up payouts before auctions open`.

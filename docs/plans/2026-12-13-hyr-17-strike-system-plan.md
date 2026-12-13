# HYR-17 Strike System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record athlete strikes for a missed proof deadline and a dispute resolved with a refund, keep `Athlete.strikeCount` correct, ban at 3 active strikes, and give staff a way to list and reverse strikes.

**Architecture:** One race-safe recorder function in `src/trust/strike-recorder.db.ts`, called inside the transactions of the expiry and dispute-refund usecase dbs so the strike commits with the outcome flip. Pure threshold rules in `src/trust/strike-policy.ts`. Staff reversal is the one usecase (`src/trust/usecases/reverse-strike/`), with its own db.

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`. One migration. No new dependencies (so no version pins to add).

**Spec:** `docs/specs/2026-12-13-hyr-17-strike-system-design.md`. Assumes every decision in spec section 9. If one changes, stop and re-plan the affected slice.

## Proposed ticket split (stacked PRs, one commit each)

Total about 1,850 lines with tests and docs, over the ~800 cap. All backend, no web, no shared package. One layer per slice.

| Slice | Content | Actor | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: this spec and plan | none | ~600 (docs only) | none |
| S1 | schema + contract: migration with backfill, `schema.prisma`, `StrikeId`, `strike-reason`, `strike-policy` | none | ~230 | S0 |
| S2 | recorder `recordStrike` + unit and integration specs | system | ~450 | S1 |
| S3a | wire expiry: `markExpired` uses the recorder, returns `newlyBanned` | system job | ~220 | S2 |
| S3b | wire dispute refund: `refund` uses the recorder, context gains `athleteId` | staff | ~260 | S2 |
| S4 | staff list strikes + reverse strike usecase + controller | staff | ~520 | S2 |
| S5 | ban notice email (expiry and dispute paths) + runbook | system | ~250 | S3a, S3b |

S3a, S3b and S4 are independent of each other and can be built in parallel after S2. S5 waits for both S3 slices. Follow-ups (spec section 8) are separate Linear tickets, not part of any slice.

## Global Constraints

- Repo style: explicit return types; no single-letter variables; braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: services and usecases never import Prisma (`npm run lint:arch` enforces). Brand casts only in `*.db.ts`. Errors are snake_case codes; log the readable detail with the class `Logger` at the throw site (`warn` for not found).
- Tests: nested `describe('when ...')`, `it` titles state only the outcome, shared setup in the describe's `beforeEach`.
- Conventional commits, one commit per slice, for example `feat(trust): record strikes and ban at three`. Stage and stop; do not commit before the user runs `/crit`.
- Branch naming: `hyr-17` for S1, stacked `hyr-17-b` and so on; rename before opening a PR.
- Commands from the worktree root. Unit: `npx vitest run <path>`. Integration: `npm run test:integration` (throwaway Postgres, see the HYR-42 notes). Final gate per slice: `npm run verify`.
- Dependencies: none added. If one becomes necessary, pin the exact version (no caret or tilde).

---

## Slice S1: schema and contract

Files:
- Create: `prisma/migrations/20261213090000_add_strike_ban_fields/migration.sql`
- Modify: `prisma/schema.prisma`
- Modify: `src/common/ids.ts`, `src/common/ids.spec.ts`
- Create: `src/common/strike-reason.ts`, `src/common/strike-reason.spec.ts`
- Create: `src/trust/strike-policy.ts`, `src/trust/strike-policy.spec.ts`

### Task S1.1: pure policy and reason types (TDD)

- [ ] Write failing specs. `strike-policy.spec.ts`: `describe('shouldBan')` with `when the active count is below the threshold` (0, 2 -> false), `when the active count equals the threshold` (3 -> true), `when the active count is above it` (4 -> true). `strike-reason.spec.ts`: guard accepts `proof_missed_deadline` and `dispute_refunded`, rejects anything else. `ids.spec.ts`: `strikeId` trims, rejects empty and over 64 chars with `strike_id_invalid`.
- [ ] Run, confirm fail.
- [ ] Implement `STRIKE_BAN_THRESHOLD = 3`, `BAN_REASON_STRIKE_LIMIT = 'strike_limit'`, `shouldBan(activeCount: number): boolean`, the `StrikeReason` union and guard, `StrikeId` brand and `strikeId()` following the existing `ids.ts` pattern.
- [ ] Run specs, pass.

### Task S1.2: migration and schema

- [ ] Write the migration SQL: `ALTER TABLE athletes ADD COLUMN banned_at TIMESTAMPTZ(3), ADD COLUMN ban_reason TEXT`; `ALTER TABLE strikes ADD COLUMN reversed_at TIMESTAMPTZ(3), ADD COLUMN reversed_by TEXT`; `CREATE UNIQUE INDEX strikes_triggering_auction_id_key ON strikes (triggering_auction_id)`; backfill `UPDATE athletes SET strike_count = (active strike count)`; then `UPDATE athletes SET is_banned = true, banned_at = now(), ban_reason = 'strike_limit' WHERE strike_count >= 3 AND is_banned = false`. "Active" means `excluded_from_count IS NULL OR excluded_from_count = false`.
- [ ] Update `schema.prisma` to match (`bannedAt`, `banReason` on `Athlete`; `reversedAt`, `reversedBy` and `@@unique([triggeringAuctionId])` on `Strike`, with `@map` snake_case). Remove the now-redundant `@@index([triggeringAuctionId])`.
- [ ] Run `npx prisma generate` and `npx prisma migrate diff` against the migrated throwaway DB to confirm schema and migration agree (no drift).
- [ ] Manual check on a DB seeded with 3 strikes for one athlete and 2 for another: after migrate, first is banned with count 3, second is not.
- [ ] Run `npm run verify`. Stage. Suggested commit: `feat(trust): add strike ban fields and strike policy`.

---

## Slice S2: the recorder

Files:
- Create: `src/trust/strike-recorder.db.ts`, `src/trust/strike-recorder.db.spec.ts`, `src/trust/strike-recorder.db.int.spec.ts`

### Task S2.1: unit specs first (Prisma mocked)

- [ ] Write failing specs for `recordStrike(tx, { athleteId, reason, auctionId })` returning `{ recorded: boolean; activeCount: number; newlyBanned: boolean }`. One `describe` per condition:
  - `when the strike is new and the athlete ends below the threshold`: athlete row locked before the insert (assert call order), strike inserted, `strikeCount` written with the active count, no ban write, no token revocation, `newlyBanned: false`.
  - `when the strike brings the athlete to the threshold`: sets `isBanned`, `bannedAt`, `banReason: 'strike_limit'`, revokes the athlete's active refresh tokens, `newlyBanned: true`.
  - `when the athlete is already banned`: strike still recorded and rolled up, no second ban write, `newlyBanned: false`.
  - `when a strike already exists for the auction`: insert is a no-op, `recorded: false`, no rollup write, `newlyBanned: false`.
  - `when the athlete does not exist`: throws a plain `Error` (programming error, the callers hold a valid id); no strike written.
- [ ] Run, confirm fail.

### Task S2.2: implement

- [ ] Implement with `SELECT id FROM athletes WHERE id = ... FOR UPDATE` via `tx.$queryRaw`, then `tx.strike.createMany({ skipDuplicates: true })` (count tells `recorded`), then `tx.strike.count` with the active filter (reuse the same `where` shape as `StrikeDb.countActiveByAthlete`; export one shared constant for it from `strike.db.ts` rather than duplicating), then `tx.athlete.update`, then `tx.refreshToken.updateMany` on ban. Use `shouldBan`.
- [ ] Specs pass.

### Task S2.3: integration spec (throwaway Postgres)

- [ ] `describe('when two strikes for one athlete commit concurrently at two existing strikes')`: run two transactions with different auction ids via `Promise.all`; assert one `newlyBanned: true` result, `isBanned` true, `strikeCount` 4, exactly one `bannedAt`.
- [ ] `describe('when the same auction is struck twice')`: second call returns `recorded: false`, one row.
- [ ] `describe('when a strike has no auction')` (null `triggeringAuctionId` allowed by the unique index): two such strikes both insert. Skip if the recorder input type requires an auction id; the recorder takes `AuctionId`, so this case belongs to the schema only: assert via a raw prisma insert.
- [ ] Run `npm run test:integration` for the file, then `npm run verify`. Stage. Commit: `feat(trust): record strikes atomically and ban at three`.

---

## Slice S3a: wire proof expiry

Files:
- Modify: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.db.ts` and its `.spec.ts` and `.int.spec.ts`
- Modify: `src/auctions/usecases/expire-proofs/expire-proofs.usecase.ts` and its `.spec.ts`
- Modify: `src/auctions/usecases/expire-proofs/expire-then-refund.int.spec.ts`

### Task S3a.1: db

- [ ] Update `expire-proofs.usecase.db.spec.ts` first: the strike is no longer `tx.strike.create`; assert the recorder runs inside the same transaction, after the outcome CAS and the refund row, with reason `proof_missed_deadline` and the auction id; assert `markExpired` returns `{ moved: false }` when the CAS misses and `{ moved: true, newlyBanned }` otherwise; assert no recorder call when the CAS misses. Run, confirm fail.
- [ ] Replace the inline `tx.strike.create` with `recordStrike(tx, ...)`. Introduce `MarkExpiredResult = { moved: false } | { moved: true; newlyBanned: boolean }`. A strike replay (`recorded: false`) is not an error here: the outcome CAS already guards the transition.
- [ ] Integration spec: the athlete at 2 prior strikes ends banned with refresh tokens revoked after one expiry; the outcome flip, refund row and strike roll back together when the recorder throws.

### Task S3a.2: usecase

- [ ] Update `expire-proofs.usecase.spec.ts`: `when the expiry bans the athlete` the usecase logs a `warn` with the athlete id (the email lands in S5); `when the db reports no move` behaviour unchanged. Adapt every `markExpired` mock to the new result shape.
- [ ] Implement the minimal change. Run the touched specs, then `npm run verify`. Stage. Commit: `refactor(trust): record the missed-deadline strike through the recorder`.

---

## Slice S3b: wire dispute refund

Files:
- Modify: `src/disputes/usecases/resolve-dispute/resolve-dispute.usecase.db.ts` and `.spec.ts` and `.int.spec.ts`
- Modify: `src/disputes/usecases/resolve-dispute/resolve-dispute.usecase.ts` and `.spec.ts`
- Modify: `src/disputes/usecases/resolve-dispute/resolve-dispute-input.ts` if the db input type lives there

### Task S3b.1: db

- [ ] Specs first: `ResolveContext` gains `athleteId` (select `raceEntry.athleteId` on the auction; branded in the db). `refund` input gains `athleteId`. New `describe('when the refund resolves the dispute')`: recorder called inside the transaction after the auction flips to `REFUNDED`, reason `dispute_refunded`; result carries `newlyBanned`. `describe('when the dispute update misses')` and `describe('when the auction flip misses')`: recorder not called, whole tx rolls back (no strike row in the integration spec). `uphold` specs gain an assertion that no strike is written.
- [ ] Implement. `ResolvedOutcome` resolved variant gains `newlyBanned: boolean` for `refund` only (use a distinct `RefundOutcome` type; leave `uphold`'s type alone).
- [ ] Integration: a `WON` auction from `PROOF_APPROVED` disputed then refunded writes one strike and one `REFUNDED` row; refunding again returns `dispute_already_resolved` and does not add a second strike.

### Task S3b.2: usecase

- [ ] Specs: `refund` passes the athlete id from the context; on `newlyBanned` logs a `warn`; Stripe refund call order and idempotency key unchanged.
- [ ] Implement. `npm run verify`. Stage. Commit: `feat(disputes): strike the athlete when a dispute is refunded`.

---

## Slice S4: staff strike list and reversal

Files:
- Create: `src/trust/staff-strike.controller.ts` and `.spec.ts`
- Create: `src/trust/dto/athlete-id-params.dto.ts`, `strike-id-params.dto.ts` and a dto spec
- Modify: `src/trust/trust.service.ts`, `trust.service.spec.ts`, `strike.db.ts` (list query plus `findAthleteSummary`; add a `strike.db.spec.ts` if none exists), `trust.module.ts`
- Create: `src/trust/usecases/reverse-strike/reverse-strike.usecase.ts`, `.usecase.db.ts`, `.module.ts`, their specs, and `reverse-strike.usecase.db.int.spec.ts`
- The athlete id and strike id params validate through the existing id constructors, like `DisputeIdParamsDto`.

### Task S4.1: list

- [ ] Specs: `TrustService.listStrikes(athleteId)` returns `{ strikes, activeCount, isBanned, bannedAt, banReason }`; `when the athlete does not exist` -> `NotFoundError('athlete_not_found')` with a `warn` log. Controller spec: `GET /staff/athletes/:athleteId/strikes`, guarded by `StaffGuard`, `Cache-Control: no-store`.
- [ ] Implement `StrikeDb.findByAthlete` (newest first) and `findAthleteSummary`. Run specs.

### Task S4.2: reverse usecase

- [ ] Usecase spec (db mocked), `describe` per branch: `when the strike does not exist` -> `strike_not_found`, warn log; `when the strike is already reversed` -> `strike_already_reversed`; `when reversal drops a strike-limit ban below the threshold` -> athlete unbanned; `when the athlete is still at or above the threshold after reversal` -> ban kept; `when the ban reason is not strike_limit` -> ban kept; `when the athlete is not banned` -> only the count changes.
- [ ] Usecase db: lock athlete row, CAS `updateMany` where `reversedAt` is null, recount, write `strikeCount`, conditional unban in the same transaction. Returns a result the usecase maps to errors. Integration spec: concurrent double reversal -> one succeeds, one `strike_already_reversed`; unban only when below threshold.
- [ ] `TrustService.reverseStrike(strikeId, staffId)` is a thin delegate to `ReverseStrikeUsecase.execute`. Controller `POST /staff/strikes/:strikeId/reverse` -> 204, takes `staffId` from `CurrentStaffId`. Import `StaffAuthModule` and `ReverseStrikeModule` in `TrustModule`.
- [ ] `npm run verify`. Stage. Commit: `feat(trust): staff endpoints to list and reverse strikes`.

---

## Slice S5: ban notice and runbook

Files:
- Create: `src/trust/athlete-ban-message.ts` and `.spec.ts`
- Modify: the expiry usecase and notifier (`expire-proofs.usecase.ts`, `expire-notifier.ts`) and the resolve-dispute usecase, plus specs
- Modify: `src/disputes/usecases/resolve-dispute/resolve-dispute.module.ts` (import `NotificationsModule`)
- Create: `docs/runbooks/strikes-and-bans.md`

### Task S5.1: message and send

- [ ] Message builder spec: kind `athlete_banned`, recipient the athlete email, text states the strike count and that appeals go to support, `idempotencyKey` `<athleteId>:athlete_banned:<bannedAt epoch ms>`. The recorder result and `MarkExpiredResult` / `RefundOutcome` carry `bannedAt` and athlete email and name needed for the message (extend the db returns rather than re-querying in the usecase).
- [ ] Usecase specs: `when the athlete was newly banned` sends the notice after commit; `when the notifier throws` the failure is logged and swallowed, the commit stands; `when not newly banned` nothing is sent.
- [ ] Implement, replacing the S3 warn-only logs.

### Task S5.2: runbook

- [ ] Write `docs/runbooks/strikes-and-bans.md`: what counts, the threshold, the pre-deploy query for S1 (`SELECT athlete_id, count(*) FROM strikes WHERE excluded_from_count IS NOT TRUE GROUP BY 1 HAVING count(*) >= 3`), how staff reverses a strike and when the ban lifts, how to handle a manual ban (set by hand in SQL, never auto-lifted), and the two known gaps from spec D5.
- [ ] `npm run verify`. Stage. Commit: `feat(trust): email the athlete when strikes ban them`.

---

## Self-review against the spec

- D2 triggers: S3a (deadline), S3b (dispute refund); uphold asserted not to strike.
- D3 and D4: S2.
- D6 and D7: S4.
- D8: S5. D9: S1.2 migration. D10: no trust-score code anywhere in the slices.
- Follow-ups in spec section 8 need Linear tickets created by the coordinator; none are built here.

# HYR-85 Settlement Unready-Athlete Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep capturing at settlement when the athlete is not payout-ready, but tell the athlete (email paragraph) and ops (log line) at that moment; and expose a derived, athlete-facing read model of auctions held by payout readiness.

**Architecture:** Slice 1 edits the settlement notification path only (db context gains `payoutStatus`, messages and notifier consume it); the capture path is untouched. Slice 2 adds a read-only usecase `ListPayoutHoldsUsecase` under `src/connect/usecases/list-payout-holds/` with its own db, fronted by `ConnectService.listPayoutHolds` and `GET /athletes/me/connect/holds`. No schema change, no migration, no env var, no flag.

**Tech Stack:** NestJS, ESM, Prisma, Vitest, Postgres (throwaway DB for `*.int.spec.ts`).

**Spec:** `docs/specs/2026-12-22-hyr-85-settlement-unready-athlete-guard-design.md`

## Global Constraints

- Branch `hyr-85` (already checked out). Conventional commits, lowercase imperative, trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before the first implementation commit; do not push without go-ahead. Move the Linear ticket to In Progress first, In Review only when staged.
- Hexagonal split: `*.usecase.ts` and services never import Prisma; only `*.usecase.db.ts` does. Flow controller -> service -> usecase -> usecase db. Register both as providers.
- Explicit return types; no single-letter names (except `i` in indexed loops); no inline `if`; blank line before `if/for/while/return/throw`; `readonly` constructor params; numeric separators on literals of 5+ digits; no barrel files; no comments unless a non-obvious why; delete dead code.
- Branded types: `AthleteId`, `RaceEntryId` from `src/common/ids`; cast only inside `*.db.ts`. Error and log codes snake_case; logs never contain email addresses.
- Tests: nested `describe` per condition (`when ...`), short `it` titles stating the outcome, shared setup in that describe's `beforeEach`.
- No new dependency. Reuse `WEB_BASE_URL` (already on `ConfigService` in `SettlementNotifier`).
- Run unit specs with `npx vitest run <path>`, integration with `npm run test:integration -- <path>` (throwaway Postgres, see `docs/runbooks` for the port 5435 note), then `npm run lint`, `npm run lint:arch`, `npm run build`.
- Do not change capture, `markPaid`, payout or the runner-up path. Task 3's regression test enforces that.

## Ticket split (read first)

| Slice | PR | Tasks | Est. lines | Depends on |
|---|---|---|---|---|
| S1 | `feat(settlement): tell unready athlete about payouts at settlement` | 1-3 | about 200 plus spec and plan docs | none |
| S2 | `feat(connect): add held-auction read model endpoint` | 4-7 | about 380 | none (parallel to S1) |
| S3 | web consumption of `GET /athletes/me/connect/holds` | web worker, not planned here | contract in spec 3.6 | S2 |

Total about 580 backend lines, each PR well under the 800 cap. One layer (backend) and one actor (athlete) per slice. Backend slices S1 and S2 are independent (disjoint files except none shared) and can be built in parallel. S3 starts after S2 merges, or against the typed response in spec 3.6 using a stub.

## File Structure

S1:
- Modify `src/auctions/usecases/settle-auctions/notification-context.ts`: add `payoutStatus: ConnectStatus`.
- Modify `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`: `notificationSelect` gains athlete Connect columns; `loadNotificationContext` sets `payoutStatus`.
- Modify `src/auctions/usecases/settle-auctions/settlement-messages.ts`: setup paragraph in `athletePaidMessage`. Needs `webBaseUrl` on the context (see Task 2).
- Modify `src/auctions/usecases/settle-auctions/settlement-notifier.ts`: pass `webBaseUrl`, log `settlement_payout_blocked`.
- Tests: `settlement-messages.spec.ts`, `settlement-notifier.spec.ts`, `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`, `settle-auctions.usecase.spec.ts`, `unready-athlete-settle.int.spec.ts` (new).

S2:
- Create `src/connect/payout-hold-filters.ts` (data builders only).
- Create `src/connect/dto/payout-holds-response.ts`.
- Create `src/connect/usecases/list-payout-holds/`: `list-payout-holds.usecase.ts`, `list-payout-holds.usecase.db.ts`, `list-payout-holds.module.ts` plus specs and one int spec.
- Modify `src/connect/connect.service.ts`, `src/connect/connect.controller.ts`, `src/connect/connect.module.ts` and their specs.

---

## Slice S1: settlement visibility

### Task 1: Carry `payoutStatus` on the notification context

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/notification-context.ts`
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts` (`notificationSelect`, `loadNotificationContext`)
- Test: `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`

**Interfaces:**
- Produces: `NotificationContext.payoutStatus: ConnectStatus` (import type from `src/connect/connect-status`).

- [ ] **Step 1: Failing tests.** In the db spec add `describe('loadNotificationContext athlete readiness')` with one nested `describe` per `ConnectStatus` (account null, details false, payouts false, all set); each stubs the Prisma row with those three columns and expects `payoutStatus` to equal the matching status. In the int spec add the same four through a real row via `createAthlete` / `createPayoutReadyAthlete` fixtures.
- [ ] **Step 2: Run, expect FAIL** (`payoutStatus` undefined).
- [ ] **Step 3: Implement.** Add `stripeConnectAccountId`, `stripeConnectDetailsSubmitted`, `stripeConnectPayoutsEnabled` to the athlete `select` in `notificationSelect`; set `payoutStatus: connectStatus(auction.raceEntry.athlete)` in the returned object. `connectStatus` is pure; no ORM import is added to any other file.
- [ ] **Step 4: Run, expect PASS.** Also confirm existing context fixtures in other specs compile (add `payoutStatus: 'READY'` to shared test builders for `NotificationContext`).
- [ ] **Step 5: Stage** (`git add`), do not commit yet.

### Task 2: Athlete email paragraph and log line

**Files:**
- Modify: `settlement-messages.ts`, `settlement-notifier.ts`, `notification-context.ts` (add `webBaseUrl: string`; set in the notifier, not the db, since config lives there; make the db return the context without it via `Omit` or a second type `LoadedNotificationContext` so the db stays config-free)
- Test: `settlement-messages.spec.ts`, `settlement-notifier.spec.ts`

**Interfaces:**
- Consumes: Task 1 `payoutStatus`.
- Produces: `settlementMessages(outcome, context)` where the `settlement_paid_athlete` text gains, only when `payoutStatus !== 'READY'`, the paragraph: `Your payouts are not set up yet, so you cannot be paid for this sponsorship until they are. Set up payouts here: ${webBaseUrl}/account/payouts`. Copy is neutral: no deadline, refund or forfeiture wording, no amounts. The bidder messages are never changed.

- [ ] **Step 1: Failing tests (messages).** Describes: `when the athlete payouts are ready` (no paragraph, text equals current), `when the athlete payouts are not ready` with a table over `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED` (paragraph present, link `${webBaseUrl}/account/payouts`, idempotency key `${auctionId}:${bidId}:settlement_paid_athlete` unchanged), `when the outcome is handed_over` (fallback bidder message unchanged, athlete message carries the paragraph when not ready).
- [ ] **Step 2: Failing tests (notifier).** `when the athlete payouts are not ready`: logger `warn` called with `settlement_payout_blocked auction=<id> athlete=<name-free> status=<status>`. Use the auction id and the athlete id only; the context has no athlete id today, so add `athleteId: AthleteId` to the context (selected in `loadNotificationContext` from `raceEntry.athleteId`, branded in the db). `when ready`: no such warn. Log only on `paid` and `handed_over`.
- [ ] **Step 3: Run, expect FAIL. Step 4: implement; Step 5: run, expect PASS.**
- [ ] **Step 6: Stage.**

### Task 3: Regression guard for the money path

**Files:**
- Test: `settle-auctions.usecase.spec.ts`; create `src/auctions/usecases/settle-auctions/unready-athlete-settle.int.spec.ts`

- [ ] **Step 1: Unit tests (should pass without production changes).** `describe('when the athlete is not payout ready')` over the notification path: `captureHold` called, `markPaid` called with the same args as for a ready athlete, totals `paid: 1`, notifier invoked once. This pins spec 3.1 so a later "helpful" guard cannot silently stop capturing.
- [ ] **Step 2: Int spec, `close-then-settle.int.spec.ts` pattern.** Unready athlete (`createAthlete`, no Connect columns), OPEN auction with a winning bid and an authorized hold, run close then settle with the stripe gateway stubbed. Assert: `status CLOSED`, `outcome AWAITING_PROOF`, escrow captured, the athlete message captured by a recording `Notifier` contains `/account/payouts`, the bidder message does not.
- [ ] **Step 3: Run unit and int specs; expect PASS** (Task 1 and 2 already merged in the branch).
- [ ] **Step 4: `npm run lint && npm run lint:arch && npm run build`.** Stage S1 and stop for `/crit`.

---

## Slice S2: held-auction read model

### Task 4: Shared predicates and DTO

**Files:**
- Create: `src/connect/payout-hold-filters.ts`, `src/connect/dto/payout-holds-response.ts`
- Test: `src/connect/payout-hold-filters.spec.ts`

**Interfaces:**
- Produces:
  - `heldBeforeOpen(now: Date): Prisma.AuctionWhereInput` = `{ status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } }`.
  - `approvedAwaitingPayout(): Prisma.AuctionWhereInput` = `{ status: 'CLOSED', outcome: 'PROOF_APPROVED', sponsorshipProof: { reviewedAt: { not: null } } }`.
  - `type PayoutHoldKind`, `PayoutHold`, `PayoutHoldsResponse` exactly as in spec 3.6 (`RaceEntryId` branded; `Date` fields).
  - Not-ready athlete filter reuses `NOT_PAYOUT_READY_ATHLETE` and `isBanned: false` (compose in the db, same shape as the two notifier dbs).
- `payout-hold-filters.ts` is data and `import type { Prisma }` only, like `blockedApproved`.

- [ ] **Step 1: Failing spec** asserting the two builders return exactly the objects above (shape test; behavioural proof is Task 6).
- [ ] **Step 2-4:** implement, run, stage.

### Task 5: `ListPayoutHoldsUsecaseDb` and `ListPayoutHoldsUsecase`

**Files:**
- Create: `list-payout-holds.usecase.db.ts`, `list-payout-holds.usecase.ts`, `list-payout-holds.module.ts` under `src/connect/usecases/list-payout-holds/`
- Test: `list-payout-holds.usecase.db.spec.ts`, `list-payout-holds.usecase.spec.ts`

**Interfaces:**
- Db (only Prisma file): 
  - `loadReadiness(athleteId: AthleteId): Promise<ConnectReadiness | null>`: the three columns, `null` if no athlete.
  - `findHeldEntries(athleteId: AthleteId, now: Date): Promise<HeldEntryRow[]>`: `raceEntry.findMany` where `athleteId`, `athlete: { isBanned: false, OR: [...NOT_PAYOUT_READY_ATHLETE] }`, `auctions: { some: { OR: [heldBeforeOpen(now), approvedAwaitingPayout()] } }`; select `id`, `raceDate`, `race.name`, and `auctions` filtered by the same OR with `status`, `outcome`, `openAt`, `closeAt`, `sponsorshipProof.reviewedAt`. Returns raw rows; brands `RaceEntryId` here.
- Usecase: `execute(athleteId: AthleteId, now: Date): Promise<PayoutHoldsResponse>`.
  1. `loadReadiness`; `null` -> log `warn` `athlete ${athleteId} not found` and throw `NotFoundException('athlete_not_found')`.
  2. `payoutStatus = connectStatus(readiness)`; if `READY` return `{ payoutStatus, holds: [] }` without calling `findHeldEntries`.
  3. For each entry split auctions by predicate (`status === 'SCHEDULED'` -> `AWAITING_OPEN`, `outcome === 'PROOF_APPROVED'` -> `AWAITING_PAYOUT`); build one `PayoutHold` per non-empty group: `auctionCount`, `since` (min `openAt` or min `reviewedAt`), `deadlineAt` (min `closeAt`, or `null` for payout).
  4. Sort by `since`, then `raceEntryId`, then kind.
- `ConnectModule` imports `ListPayoutHoldsModule` (exports the usecase); `ConnectService.listPayoutHolds(athleteId)` delegates with `new Date()` injected the same way `ConnectService` already gets time (reuse its clock if present; otherwise pass `new Date()` from the service, never inside the usecase).

- [ ] **Step 1: Failing usecase unit tests** (db mocked). Describes:
  - `when the athlete is not found` -> throws `athlete_not_found`, logs warn.
  - `when the athlete is ready` -> returns `holds: []`, `findHeldEntries` not called, `payoutStatus` `READY`.
  - `when the athlete is not ready and has no held auctions` -> `holds: []`, status echoed.
  - `when an entry has scheduled and approved auctions` -> two holds, correct counts.
  - `when several auctions are held in one entry` -> `since` min `openAt`, `deadlineAt` min `closeAt`.
  - `when auctions await payout` -> `deadlineAt` null, `since` min `reviewedAt`.
  - `when several entries are held` -> ordered by `since`.
- [ ] **Step 2: Failing db spec** asserting the `findMany` where and select shape use `heldBeforeOpen(now)`, `approvedAwaitingPayout()`, `isBanned: false` and `NOT_PAYOUT_READY_ATHLETE`.
- [ ] **Step 3: Run, expect FAIL. Step 4: implement. Step 5: run, expect PASS. Step 6: stage.**

### Task 6: Integration proof, including equivalence with the notifiers

**Files:**
- Test: `list-payout-holds.usecase.db.int.spec.ts` (throwaway Postgres)

- [ ] **Step 1: Fixture table.** Rows: pre-open `SCHEDULED` (excluded), held `SCHEDULED` past `openAt` and before `closeAt` (included), `SCHEDULED` past `closeAt` (excluded), `OPEN` (excluded), `AWAITING_PROOF` closed (excluded), `PROOF_APPROVED` closed (included), banned athlete (excluded), another athlete's entry (excluded), `READY` athlete (usecase returns empty; db row query returns none because of the athlete filter).
- [ ] **Step 2: Equivalence.** For the same fixtures, assert the set of `raceEntryId`s with a held `SCHEDULED` auction equals `NotifyHeldAuctionsUsecaseDb.findHeld` (ignoring its `emailVerifiedAt` and `payoutHoldNotifiedAt` filters by seeding verified, unnotified athletes), and the `AWAITING_PAYOUT` set equals `NotifyBlockedPayoutsUsecaseDb.findDue` for an entry with `payoutRemindersSent` 0 and an approval older than one day.
- [ ] **Step 3: Status flip.** After setting the three Connect columns on the athlete, the same query returns no entries.
- [ ] **Step 4: Run int, expect PASS.**

### Task 7: Service, controller, module wiring

**Files:**
- Modify: `src/connect/connect.service.ts`, `connect.controller.ts`, `connect.module.ts`
- Test: `connect.service.spec.ts`, `connect.controller.spec.ts`, `connect.int.spec.ts`

**Interfaces:**
- `ConnectService.listPayoutHolds(athleteId: AthleteId): Promise<PayoutHoldsResponse>` thin delegate to the usecase.
- `@Get('holds')` on `ConnectController`: `getHolds(@CurrentAthleteId() currentAthleteId)`, uses `requireAthleteId`, returns the service value unchanged. Route `GET /athletes/me/connect/holds`, same `JwtAuthGuard`. No throttle (read, same as `status`).

- [ ] **Step 1: Failing tests.** Service delegates with the athlete id; controller: `when the token has no athlete id` -> `UnauthorizedException('invalid_token')`; `when authenticated` -> returns the service result. HTTP int spec (`connect.int.spec.ts` pattern): unauthenticated 401; unready athlete with one held and one blocked entry gets both holds and `payoutStatus` non-`READY`; ready athlete gets `holds: []`.
- [ ] **Step 2: Run, expect FAIL. Step 3: implement. Step 4: run, expect PASS.**
- [ ] **Step 5: Docs.** Add the endpoint and shape to the API docs location used for `connect/status` (grep `connect/status` under `docs/` and `web/src/lib/connect/connect-api.ts` types; if a shared package type exists, add `PayoutHoldsResponse` there so the web worker imports it rather than redeclaring). Add the HYR-57 section 10 F6 and F10 lines pointing at this spec.
- [ ] **Step 6: `npm run lint && npm run lint:arch && npm run build && npx vitest run src/connect`.** Stage S2 and stop for `/crit`.

## Done criteria

- Unready athlete settle: capture, `AWAITING_PROOF`, email paragraph and `settlement_payout_blocked` warn; ready athlete output byte-identical to before.
- `GET /athletes/me/connect/holds` returns the spec 3.6 shape, `[]` when ready, proven equivalent to the HYR-76 and HYR-77 predicates.
- No schema change, no new env var, no new error code, no change to capture, payout or runner-up code.

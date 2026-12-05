# HYR-28 Staff Proof Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff list pending proofs, view media via signed URL, approve (auction -> `PROOF_APPROVED`) or reject (reason, athlete may resubmit).

**Architecture:** New `PROOF_APPROVED` outcome; `review-proof` usecase (+ own db) under `src/proofs/usecases/`; list and media-url on the existing `SponsorshipProofService`/`Db`; `StaffProofReviewController` at `staff/proofs`. Mirrors HYR-33 (`StaffRaceEntryReviewController`, `ReviewVerificationUsecase`).

**Tech Stack:** NestJS 12 ESM, Vitest, Prisma 6.19.3. No new dependencies.

**Spec:** `docs/specs/2026-12-05-hyr-28-staff-proof-review-design.md` (decisions R1-R13, open questions section 9).

**Base:** stack on `hyr-13-d` (PRs #72-75), or on main once they merge. This worktree currently holds only HYR-13 S1; rebase first or the submit usecase, athlete controller and `findExpirable` will be missing.

## Proposed ticket split (read first)

Total about 1,350 lines (tests and docs included), over the 800 cap, single actor (staff), single layer (backend). Split into stacked, independently mergeable PRs. Suggested sub-tickets under HYR-28:

| Slice | Branch | Layer / actor | Depends on | Est. lines | Tasks |
|---|---|---|---|---|---|
| S0 docs | `hyr-28` | docs | none | spec + plan | none |
| S1 schema | `hyr-28-a` | schema | S0, HYR-13 merged | 60 | 1 |
| S2 review usecase | `hyr-28-b` | backend, staff | S1 | 560 | 2-4 |
| S3 read side (queue, media-url, athlete filter) | `hyr-28-c` | backend, staff + athlete read | S1 | 380 | 5-7 |
| S4 controller and wiring | `hyr-28-d` | backend, staff | S2, S3 | 330 | 8-10 |

Parallelism: S2 and S3 are independent of each other (both only need S1) and can be built in parallel; S4 waits for both. No web slice: athlete web already renders APPROVED; staff web is a new ticket (spec OPEN Q1).

Branch names zero-padded (`hyr-28`). Conventional commits ending with the Co-Authored-By line from the session reminder. Stage and stop before committing implementation work (user runs `/crit`). Move Linear HYR-28 to In Progress when starting, In Review when staged. Fresh worktree: `npm ci`, `npx prisma generate`.

Follow-ups to file as their own tickets (not footnotes): staff web review UI, queue cursor pagination, review history table (only if HYR-19 needs it), proof approve/reject notifications, HYR-15 expiry must CAS on `outcome = AWAITING_PROOF`.

## File map

| File | Action | Task |
|---|---|---|
| `prisma/schema.prisma` | add `PROOF_APPROVED` to `AuctionOutcome` | 1 |
| `prisma/migrations/<ts>_proof_approved_outcome/migration.sql` | new | 1 |
| `src/proofs/usecases/review-proof/review-proof-input.ts` | new | 2 |
| `src/proofs/usecases/review-proof/review-proof.usecase.db.ts` | new | 2 |
| `src/proofs/usecases/review-proof/review-proof.usecase.ts` | new | 3 |
| `src/proofs/usecases/review-proof/review-proof.module.ts` | new | 3 |
| `src/proofs/sponsorship-proof.db.ts` | add `listAwaitingReview`, `countAwaitingReview`; widen `listOwnAwaiting` | 5, 7 |
| `src/proofs/sponsorship-proof.service.ts` | add `listAwaitingReview`, `getMediaAccess`, `reviewProof` | 6, 8 |
| `src/proofs/dto/reviewed-proof.dto.ts`, `reject-proof.dto.ts` | new | 8 |
| `src/proofs/staff-proof-review.controller.ts` | new | 9 |
| `src/proofs/proofs.module.ts` | import `StaffAuthModule`, `StorageModule`, `ReviewProofModule`; register controller | 10 |

All new `*.spec.ts` files sit next to their subject. Test style: nested `describe('when ...')`, short `it` titles (user convention).

## Task 1 (S1): PROOF_APPROVED outcome

**Files:** `prisma/schema.prisma`, new migration.

- [ ] Add `PROOF_APPROVED` to `enum AuctionOutcome` after `AWAITING_PROOF`.
- [ ] Migration `ALTER TYPE "auction_outcome" ADD VALUE 'PROOF_APPROVED';` as its own migration file with nothing else (a new enum value cannot be used in the same transaction). Generate with `npx prisma migrate dev --create-only`, check the SQL is exactly that line.
- [ ] `npx prisma generate`. Run `npm run build` (no exhaustive-switch breakages expected; grep `AuctionOutcome` switch/Record usages and fix any).
- [ ] Int test (extend `src/proofs/sponsorship-proof.db.int.spec.ts`, throwaway DB): an auction can be updated to `PROOF_APPROVED` and read back; `findExpirable` does not return it.
- [ ] Stage. Est. 60 lines.

## Task 2 (S2): review usecase db

**Files:** `src/proofs/usecases/review-proof/review-proof-input.ts`, `review-proof.usecase.db.ts`, specs.

Input types (no ORM, branded):

```ts
export type ReviewProofInput = {
  auctionId: AuctionId;
  decision: 'APPROVE' | 'REJECT';
  reviewerId: StaffId;
  reviewedMediaKey: SponsorshipProofKey;
  reason: string | null;
};
```

`ReviewProofUsecaseDb` (only ORM file of the usecase):

- `approve(input: { auctionId; reviewedMediaKey; reviewerId; at }): Promise<boolean>`: `$transaction` doing proof `updateMany({ where: { auctionId, reviewStatus: 'PENDING', mediaKey, auction: { outcome: 'AWAITING_PROOF' } }, data: { reviewStatus: 'APPROVED', reviewedBy, reviewedAt: at, rejectionReason: null } })`, then auction `updateMany({ where: { id: auctionId, outcome: 'AWAITING_PROOF' }, data: { outcome: 'PROOF_APPROVED' } })`. If either `count !== 1`, throw a module-private sentinel inside the callback to roll back, catch it outside and return `false`.
- `reject(input: { auctionId; reviewedMediaKey; reviewerId; reason; at }): Promise<number>`: single proof `updateMany` with the same `where`, data `REJECTED`, `rejectionReason`, `reviewedBy`, `reviewedAt`.
- `findState(auctionId): Promise<{ outcome; proof: { status; mediaKey } | null } | null>`: for miss diagnosis; `mediaKey` branded via `sponsorshipProofKey()` at this I/O boundary.

Steps:

- [ ] Write unit spec with a mocked Prisma client (pattern: `submit-proof.usecase.db.spec.ts`): approve issues both updates in one `$transaction`; approve returns `false` and does not leave the auction changed when the second update matches 0 (assert the sentinel path); reject passes the exact `where`; `findState` brands the key and returns `null` for a missing auction.
- [ ] Run, see fail; implement; run, see pass.
- [ ] Int spec (throwaway DB, `describe.skipIf`): approve flips proof and auction; approve on auction `DISPUTED` leaves proof `PENDING` (rollback); two concurrent approves, exactly one returns `true`; reject keeps outcome `AWAITING_PROOF`; wrong media key matches nothing.
- [ ] Stage. Est. 330 lines.

## Task 3 (S2): review usecase

**Files:** `review-proof.usecase.ts`, `review-proof.module.ts`, spec.

`ReviewProofUsecase.execute(input): Promise<void>`:

1. For REJECT: `reason = input.reason?.trim() ?? ''`; empty -> `InvalidValueError('rejection_reason_required')`.
2. `at = new Date()`; call `db.approve` or `db.reject`. Miss (`false` / `0`) -> `throwForMiss(auctionId, reviewedMediaKey)`.
3. `throwForMiss` reads `db.findState`: null or `proof == null` -> `NotFoundError('proof_not_found')`; proof status not `PENDING` -> `ConflictError('proof_not_pending')`; outcome not `AWAITING_PROOF` -> `ConflictError('proof_not_awaiting')`; media key differs -> `ConflictError('proof_media_changed')`. Each logs `warn` with ids first. Order is as listed so a double approve reports `proof_not_pending`.
4. Never calls storage, Stripe or notifications.

Module `ReviewProofModule` provides `ReviewProofUsecase`, `ReviewProofUsecaseDb`, exports the usecase (copy `ReviewVerificationModule`).

- [ ] Spec with mocked db, `describe` per condition: when approving (calls approve, resolves), when rejecting with a reason (trimmed reason passed), when rejecting with a blank reason (throws, db untouched), and one `describe` per miss diagnosis (not found, proof not pending, auction not awaiting, media changed), including that approve/reject share the same diagnosis.
- [ ] Implement, run, pass. Stage. Est. 230 lines (S2 total about 560 with Task 2).

## Task 4 (S2): verify slice

- [ ] `npm run verify` (lint, build, unit tests; int tests when Postgres is reachable). Fix findings. Stage; stop for `/crit`.

## Task 5 (S3): queue db queries

**Files:** `src/proofs/sponsorship-proof.db.ts`, `.db.spec.ts`, `.db.int.spec.ts`.

Add exported type `AwaitingProofRecord = { auctionId; athleteId; athleteName; raceName; raceDate; zone; bibNumber: string | null; mediaKey: SponsorshipProofKey; mediaKind; contentType; sizeBytes; submittedAt; proofDeadlineAt: Date }`.

- `listAwaitingReview(limit: number): Promise<AwaitingProofRecord[]>`: `sponsorshipProof.findMany({ where: { reviewStatus: 'PENDING', auction: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null } } }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }], take: limit, select: ... })` joining auction -> raceEntry (athlete id/name, race name, raceDate, bibNumber). Brand ids/keys here (I/O boundary). `proofDeadlineAt` null cannot happen for these rows; follow the `listOwnAwaiting` `flatMap` guard style rather than a cast.
- `countAwaitingReview(): Promise<number>` with the same `where`.

- [ ] Unit spec for the exact query shape and mapping (including bibNumber null); int spec for ordering, cap, count, exclusion of APPROVED/REJECTED proofs and of auctions not `AWAITING_PROOF`.
- [ ] Implement, pass. Est. 180 lines.

## Task 6 (S3): service read methods

**Files:** `src/proofs/sponsorship-proof.service.ts`, spec; `proof-media-limits.ts` already has `PROOF_SIGNED_URL_TTL_SECONDS`.

- Inject `DocumentStorage` into `SponsorshipProofService` (constructor `readonly`).
- `listAwaitingReview(): Promise<{ items: AwaitingProofRecord[]; pendingTotal: number }>`: limit constant `AWAITING_REVIEW_LIMIT = 50`; run list and count together.
- `getMediaAccess(auctionId): Promise<ProofMediaAccess>`: `db.findByAuctionId`; null -> warn + `NotFoundError('proof_not_found')`; `storage.signedGetUrl(sponsorshipProofKey(proof.mediaKey), PROOF_SIGNED_URL_TTL_SECONDS)`; returns `{ url, expiresAt, mediaKey, mediaKind, contentType }`. Works for any status (spec R8).
- [ ] Spec: when the proof exists (any status, signs with 300s, expiresAt computed), when no proof (404 code, storage untouched), when the list has more than the cap (total reflects count, items from db), existing `listOwn`/`findExpirable` tests still pass.
- [ ] Implement, pass. Est. 120 lines.

## Task 7 (S3): widen athlete read filter

**Files:** `sponsorship-proof.db.ts` `listOwnAwaiting`, specs.

- [ ] Change `outcome: 'AWAITING_PROOF'` to `outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED'] }`; keep ordering and cap. Rename nothing (avoid churn); leave `listOwnAwaiting` name.
- [ ] Update unit assertion; int test: an approved auction appears with `proof.status = APPROVED`, and an auction in `COMPLETED` does not. Verify `findExpirable` unchanged (regression test from Task 1 stays).
- [ ] `npm run verify`; stage. Est. 80 lines.

## Task 8 (S4): DTOs and service review delegate

**Files:** `src/proofs/dto/reviewed-proof.dto.ts`, `reject-proof.dto.ts`, specs; `sponsorship-proof.service.ts`.

- `ReviewedProofDto { reviewedMediaKey: SponsorshipProofKey }` with `@Transform(({ value }) => typeof value === 'string' ? sponsorshipProofKey(value) : value)` and `@IsString()` (copy `ReviewedDocumentDto`).
- `RejectProofDto extends ReviewedProofDto` with trimmed `@Length(1, 500)` `reason` (copy `RejectVerificationDto`).
- Approve takes `ReviewedProofDto` directly (no empty subclass).
- Service: inject `ReviewProofUsecase`; `reviewProof(input: ReviewProofInput): Promise<void>` delegates to `usecase.execute`.
- [ ] DTO specs through `createValidationPipe()` (valid key, bad key -> 400 `validation_failed`, reason trim, 500 ok, 501 rejected, blank rejected). Service spec: delegates once.
- [ ] Implement, pass. Est. 120 lines.

## Task 9 (S4): staff controller

**Files:** `src/proofs/staff-proof-review.controller.ts`, spec. Reuse `AuctionIdParamsDto` (`src/proofs/dto/auction-id-params.dto.ts`).

```ts
@Controller('staff/proofs')
@UseGuards(StaffGuard)
export class StaffProofReviewController {
  // GET awaiting-review -> service.listAwaitingReview()
  // GET :auctionId/media-url (@Header('Cache-Control','no-store')) -> service.getMediaAccess(params.auctionId)
  // POST :auctionId/approve (@HttpCode(204)) -> service.reviewProof({ decision: 'APPROVE', reviewerId: staffId, reason: null, ... })
  // POST :auctionId/reject  (@HttpCode(204)) -> service.reviewProof({ decision: 'REJECT', reason: body.reason, ... })
}
```

`reviewerId` comes only from `@CurrentStaffId()`; the body never supplies it.

- [ ] Controller spec modeled on `staff-race-entry-review.controller.spec.ts`: `StaffGuard` on the class, 204 on approve/reject, `no-store` on media-url, each method passes the right input, reviewer id from the decorator.
- [ ] Implement, pass. Est. 110 lines.

## Task 10 (S4): module wiring and end-to-end check

**Files:** `src/proofs/proofs.module.ts`, `src/proofs/proofs.module.spec.ts` if the repo has a boot test pattern (check how `RacesModule` is covered).

- [ ] `ProofsModule`: add `StaffAuthModule`, `StorageModule`, `ReviewProofModule` to imports and `StaffProofReviewController` to controllers.
- [ ] Wire test (Nest `Test.createTestingModule` with the app module, or the existing e2e pattern): app boots, route table contains the four `staff/proofs` routes, an unauthenticated request gets 401.
- [ ] `npm run verify`. Update memory file for HYR-28 after merge (outside this plan). Stage; stop for `/crit`. Est. 100 lines.

## Self-review against spec

- R1-R13 each map to a task: R2 Task 1; R3-R6 Tasks 2-3; R7 Task 5-6; R8 Task 6; R9 Task 7; R10 Task 1 int test; R11 Tasks 2-3, 6, 8; R12 Tasks 3, 8-9; R13 no task by design.
- No placeholders; open questions Q1-Q5 in the spec do not block Tasks 1-10 (Q1/Q2 only change follow-up tickets).

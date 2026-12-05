# HYR-28 Staff Proof Review API Design

Ticket: HYR-28 "Staff manual review queue (approve/reject proof)". The ticket has no description; scope comes from the HYR-13 spec (P5, P8, section 9) and the core spec.
Depends on: HYR-13 (proof upload, PRs #72-75: `sponsorship_proofs` media columns, `findExpirable`, athlete API), HYR-29 (staff auth), HYR-33 (pattern to copy). Blocks: HYR-14 (payout selects `PROOF_APPROVED`), HYR-19 (arbitration of disputed proof).
Status: design decided by the planner without a live interview (subagent run). Items marked OPEN in section 9 need a user nod before build; everything else follows existing decisions.

## 1. Where HYR-13 left things

Verified in branch `hyr-13-d` (this worktree is on S1 only; HYR-28 stacks on `hyr-13-d`, or on main once #72-75 merge).

- `SponsorshipProof` (`sponsorship_proofs`): `id`, `auctionId` (unique), `mediaKey`, `mediaKind` (PHOTO/VIDEO), `contentType`, `sizeBytes`, `submittedAt`, `reviewStatus` (PENDING/APPROVED/REJECTED), `rejectionReason`, `reviewedBy`, `reviewedAt`. Index `(review_status, submitted_at)` already exists for the queue. No further proof-table migration is needed.
- `AuctionOutcome` has no `PROOF_APPROVED`. Submit leaves the auction in `AWAITING_PROOF`. Settlement (HYR-12) already moved the money (`CAPTURED` escrow row) when it set `AWAITING_PROOF` and `proofDeadlineAt`.
- Submit already: locks an `APPROVED` proof (`proof_already_approved`), allows replacing `PENDING`/`REJECTED` (resets review columns, new random media key per submission), sniffs and server-copies media.
- `findExpirable` (for HYR-15) selects `outcome = AWAITING_PROOF AND deadline passed AND (no proof OR REJECTED)`. A `PENDING` proof is never expired by the clock; staff must decide.
- Athlete `GET /athlete/proofs` lists only `AWAITING_PROOF` auctions. Athlete web `ProofList` already renders APPROVED/REJECTED labels and hides upload when APPROVED.
- Storage port `DocumentStorage.signedGetUrl(key, ttl)` exists, and `PROOF_SIGNED_URL_TTL_SECONDS = 300` already exists in `proof-media-limits.ts`. Objects are stored with `Content-Disposition: attachment`.
- No staff web exists (HYR-33 shipped API only; staff authenticate via `POST /staff/auth/*`, no web login for staff).

## 2. Goal

An authenticated staff member can list proofs waiting for review, view the media through a short-lived signed URL, and approve or reject each one. Approval makes the auction payout-due (`PROOF_APPROVED`) for HYR-14. Rejection returns the proof to the athlete with a reason; they may resubmit until the deadline.

Out of scope: payout, commission, `COMPLETED` (HYR-14); dispute handling and `DISPUTED` transitions (HYR-19); expiry, refund, grace after late rejection (HYR-15); notifications to athlete/bidder (separate ticket already listed in HYR-13 section 9); staff web UI (OPEN Q1); roles; per-reviewer assignment.

## 3. Decisions

| # | Topic | Decision |
|---|---|---|
| R1 | Surface | Backend only. Controller `StaffProofReviewController` under prefix `staff/proofs`, `@UseGuards(StaffGuard)`, `@CurrentStaffId()`, no roles (same as HYR-33). Any active staff can review any proof. |
| R2 | New auction state | Add `PROOF_APPROVED` to `AuctionOutcome` ("money captured, proof good, payout due"). One migration, `ALTER TYPE ... ADD VALUE`, no data change. Meaning is fixed for HYR-14: it selects `PROOF_APPROVED` and moves it to `COMPLETED`. |
| R3 | Approve transaction | One Prisma transaction in the review usecase db: (a) proof `updateMany where id AND reviewStatus = PENDING AND mediaKey = reviewedMediaKey` set `APPROVED`, `reviewedBy`, `reviewedAt`, `rejectionReason = null`; (b) auction `updateMany where id AND outcome = AWAITING_PROOF` set `PROOF_APPROVED`. If either count is 0 the transaction rolls back (sentinel throw inside `$transaction`, caught outside) and the usecase diagnoses the miss (R5). |
| R4 | Reject | Single `updateMany` on the proof: `PENDING` and same `mediaKey` -> `REJECTED`, `rejectionReason`, `reviewedBy`, `reviewedAt`. Auction stays `AWAITING_PROOF` (HYR-13 P6). The auction outcome must still be `AWAITING_PROOF` (checked in the same `where` through the relation) so a disputed or settled auction cannot be rejected. Reason trimmed 1-500 at the DTO (400 `validation_failed`), re-checked in the usecase (`rejection_reason_required`). |
| R5 | Optimistic check and miss diagnosis | Echo `reviewedMediaKey` (the key shown in the queue item) instead of `submittedAt` that HYR-13 P8 suggested. Reason: media key is a fresh random key per submission, so it is exactly "the thing the reviewer looked at", needs no timestamp precision care, and mirrors HYR-33's `reviewedDocumentKey`. On a miss the usecase reads state and throws: no auction/proof -> 404 `proof_not_found`; proof not `PENDING` -> 409 `proof_not_pending`; auction not `AWAITING_PROOF` -> 409 `proof_not_awaiting`; key differs -> 409 `proof_media_changed`. |
| R6 | Deadline | Review is allowed after `proofDeadlineAt` for a proof that was submitted before it (HYR-13 P7: staff must decide). Approve after the deadline is valid. Reject after the deadline leaves a `REJECTED` proof that `findExpirable` then picks up (HYR-15 owns what happens next). No deadline check in review. |
| R7 | Queue | `GET /staff/proofs/awaiting-review`: proofs with `reviewStatus = PENDING` on auctions with `outcome = AWAITING_PROOF`, oldest `submittedAt` first (tie-break `id`), hard cap 50. Response `{ items, pendingTotal }`: `pendingTotal` is a count of all matching rows so a hidden backlog is visible. Cursor pagination stays a follow-up (OPEN Q2). Item: `{ auctionId, athleteId, athleteName, raceName, raceDate, zone, bibNumber, mediaKey, mediaKind, contentType, sizeBytes, submittedAt, proofDeadlineAt }`. Never bidder identity or bid amounts. |
| R8 | Viewing media | `GET /staff/proofs/:auctionId/media-url` returns `{ url, expiresAt, mediaKey, mediaKind, contentType }` with `Cache-Control: no-store`, 300s signed GET (HYR-33 style, JSON not 302). Available for any existing proof regardless of status, so HYR-19 arbitration can view approved and rejected proofs without new code. 404 `proof_not_found`. No storage port change; photos load in `<img>`, videos download (HEVC `.mov` may not play in-browser, as the HYR-13 spec already noted). |
| R9 | Athlete read model | Widen `listOwnAwaiting` filter to `outcome IN (AWAITING_PROOF, PROOF_APPROVED)` so the athlete sees APPROVED (HYR-13 P13). Athlete web already handles APPROVED; no web change. |
| R10 | Expiry interaction | `PROOF_APPROVED` is outside `findExpirable`'s `outcome = AWAITING_PROOF`, so an approved auction can never be expired or refunded by HYR-15. HYR-15's expiry write must still CAS on `outcome = AWAITING_PROOF` (already noted in memory). |
| R11 | Layering | Usecase layer is warranted: `src/proofs/usecases/review-proof/` (`review-proof.usecase.ts`, `review-proof.usecase.db.ts`, input type, module), same shape as `review-verification`. Queue and media-url stay thin: `SponsorshipProofService` + `SponsorshipProofDb` (list query added to the existing db, `DocumentStorage` injected into the service like `RaceEntryService`). Controller -> service -> usecase -> usecase db. No shortcut interface needed: the usecase db is new and narrow. |
| R12 | Brands and errors | Reuse `AuctionId`, `StaffId`, `SponsorshipProofId`, `SponsorshipProofKey`. All errors are snake_case domain errors with the human message logged via `Logger.warn`. HTTP codes: approve and reject 204. |
| R13 | Audit trail | `reviewedBy` and `reviewedAt` are kept on the proof (no FK to staff, same as bib review). Resubmission after a rejection overwrites them (existing `replaceProof`), so only the latest decision is stored. A review history table is not built (OPEN Q3). |

## 4. HTTP contract

All routes: `StaffGuard` (bearer staff access token), 401 `invalid_token` when missing or wrong.

| Route | Body | Success | Errors |
|---|---|---|---|
| `GET /staff/proofs/awaiting-review` | none | 200 `{ items: AwaitingProofItem[], pendingTotal: number }` | 401 |
| `GET /staff/proofs/:auctionId/media-url` | none | 200 `{ url, expiresAt, mediaKey, mediaKind, contentType }`, `Cache-Control: no-store` | 400 `validation_failed` (bad id), 404 `proof_not_found` |
| `POST /staff/proofs/:auctionId/approve` | `{ reviewedMediaKey }` | 204 | 400, 404 `proof_not_found`, 409 `proof_not_pending`, `proof_not_awaiting`, `proof_media_changed` |
| `POST /staff/proofs/:auctionId/reject` | `{ reviewedMediaKey, reason }` (reason trimmed 1-500) | 204 | same as approve, plus 400 `rejection_reason_required` |

`reviewedMediaKey` is validated by the existing `sponsorshipProofKey` constructor in a DTO `@Transform`, as `ReviewedDocumentDto` does for bib review.

## 5. What HYR-14 and HYR-19 get from this

HYR-14 (payout, 15% / $5 min commission): select auctions `outcome = PROOF_APPROVED`; the proof row has `reviewedAt`/`reviewedBy`; the captured escrow row and `commissionCents` come from HYR-12 as before. HYR-14 moves `PROOF_APPROVED -> COMPLETED` with its own CAS. HYR-28 does not touch commission or Stripe.

HYR-19 (arbitration): the proof stays after approval (locked; submit refuses replace). Staff can fetch the media of any proof by `auctionId` (R8). A dispute transition away from `PROOF_APPROVED` or `AWAITING_PROOF` to `DISPUTED` is HYR-19's; HYR-28's CAS on `AWAITING_PROOF` means review fails safely (`proof_not_awaiting`) once an auction is disputed. Rejection history is limited to the latest decision (R13).

## 6. Error and concurrency cases

- Two reviewers approve the same proof: second matches 0 rows, state read shows not pending -> 409 `proof_not_pending`.
- Athlete replaces the media while staff reviews: key differs -> 409 `proof_media_changed`; queue refetch shows the new submission.
- Approve and proof/auction update half-applied: impossible, single transaction.
- Approve racing HYR-15 expiry: expiry only picks `REJECTED`/no-proof, review only acts on `PENDING`, disjoint.
- Auction already `PROOF_APPROVED` (second approve on an approved proof): proof is `APPROVED` -> 409 `proof_not_pending`.
- Storage signing failure on media-url: propagates as 500, nothing written.

## 7. Testing

Unit (Vitest, mocks): review usecase (each decision, reason handling, each miss diagnosis, rollback on partial update), service (list, media access TTL), controller metadata (guard, 204, no-store) and calls, DTOs (key transform, reason trim/length/blank). Integration (throwaway Postgres, skipIf unreachable): approve flips both rows atomically and rolls back when the auction CAS fails; reject keeps outcome; concurrent double-approve yields one winner; queue ordering, cap, `pendingTotal`; `listOwnAwaiting` includes `PROOF_APPROVED`; `findExpirable` excludes approved.

## 8. Size and split

About 1,350 lines including tests (docs excluded), over the 800 cap. Single layer (backend) and single actor (staff) but still split into a tiny schema PR plus three backend PRs (usecase and read side parallel, controller last); see the plan header. Backend only; no web.

## 9. Open questions

1. Staff web UI. HYR-13 section 9 said "API and web". No staff web login or staff area exists, and HYR-33 shipped API only. Recommendation: API only here; create a separate ticket "staff review web (login + bib + proof queue)". Needs user nod.
2. Queue pagination. HYR-13 section 9 lists "pagination beyond 50" under HYR-28. Recommendation: cap 50 plus `pendingTotal` now, cursor pagination as a follow-up ticket (proof volume is low: only paid auctions with a winner). Needs user nod.
3. Review history. Only the latest decision survives resubmission. If arbitration (HYR-19) needs the full trail, add a `proof_reviews` table there or in a follow-up. Recommendation: skip now.
4. Sponsor identity. Bidders carry only an email; there is no sponsor name or logo to show reviewers, so staff can only judge "is a sponsor placement visible on the right zone". Confirm that is the intended review criterion; richer sponsor data is a new feature, not this ticket.
5. Notifications to the athlete on approve/reject are not sent (already a separate ticket in HYR-13). Confirm the athlete discovering the status via `GET /athlete/proofs` is acceptable until that ships.

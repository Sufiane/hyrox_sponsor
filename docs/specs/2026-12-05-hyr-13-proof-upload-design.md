# HYR-13 Proof upload flow (photo/video, 48h post-race deadline) Design

Date: 2026-12-05
Ticket: HYR-13 "Proof upload flow (photo/video, 48h post-race deadline)", milestone M3 Proof & Payout. The ticket has no description; everything below is derived from code, earlier specs and project memory.
Depends on: HYR-12 (`AWAITING_PROOF` = money captured, `proofDeadlineAt` set at settlement), HYR-69 (exactly one `WON` bid per paid auction), HYR-6/HYR-21 (storage port, sniffing, signed URLs), Blocks: HYR-28 (staff manual review queue, owns `PROOF_APPROVED`), which in turn blocks HYR-14 (payout); HYR-15 (expiry, refund, reminders) consumes the deadline query added here.
Status: scope confirmed by the user (see section 9). Staff review and the `PROOF_APPROVED` outcome are out of this ticket and live in HYR-28; expiry, refund, reminders and grace live in HYR-15.

## 1. Context (what already exists)

- `SponsorshipProof` model (`sponsorship_proofs`), unique on `auction_id`, fields `mediaUrl`, `submittedAt`, `reviewStatus` (`PENDING/APPROVED/REJECTED`), `reviewedBy`, `reviewedAt`. `src/proofs/` has only a read-by-auction service and db. Nothing writes it.
- `Auction.outcome AWAITING_PROOF` is reached only through HYR-12 `markPaid`, which also sets `proofDeadlineAt = proofDeadline(raceDate)` (`raceDate + 48h`, `PROOF_WINDOW_HOURS`, `src/auctions/auction-window.ts`). `raceDate` is the race start instant, not the end.
- Athlete owns the auction through `auction.raceEntry.athleteId`.
- Storage: `DocumentStorage` port (`put`, `delete`, `signedGetUrl`), S3 adapter (MinIO locally), `StorageKey = DocumentKey | ResultProofKey`, magic-byte sniffer for jpg/png/webp/pdf, `MAX_DOCUMENT_BYTES = 10 MiB`, multipart upload through `FileInterceptor` in memory. Brand + key-builder pattern in `src/common/result-proof-key.ts`.
- Core spec says: proof is photo or video, within 48h post-race, staff manual approve/reject (HYR-28), auto-refund if no proof (HYR-15), non-refundable processing fee kept on failed auctions.
- Athlete web has `/account/entries` and `/account/payouts`.

## 2. Goals and non-goals

Goals
- A winning athlete can upload one photo or video proving the sponsor placement, until `proofDeadlineAt`, and see its review status.
- The stored proof is `PENDING`, ready for the HYR-28 staff queue; the "no valid proof at deadline" state is queryable for HYR-15 (`findExpirable`).

Non-goals (own tickets, see section 9)
- Staff review: list, detail, approve, reject, reviewer id, rejection reason capture, and the `PROOF_APPROVED` outcome and transition (HYR-28).
- Transfer to the athlete, commission, `COMPLETED` outcome (HYR-14).
- Deadline expiry job, refund, reminders, grace after rejection, strike on missed proof, `FORFEITED_FEE` (HYR-15).
- Notifications on approve/reject (needs new `NotificationKind` values and bidder/athlete copy).
- Dispute raising by the bidder, multiple media per proof, video transcoding, EXIF/geo checks.

## 3. Decisions

| # | Question | Decision |
|---|---|---|
| P1 | Upload transport (confirmed D1) | Two-step direct-to-storage upload: (1) `POST` asks the API for a presigned POST (size and content-type conditions enforced by the storage service), (2) browser uploads straight to the bucket, (3) `POST` confirm; the API HEADs the object, reads the first bytes, sniffs the real type, writes the row. Rationale: phone videos are 50-150 MB; the HYR-21 path buffers the whole file in API memory (multer memory storage) and its 10 MiB cap rejects almost every real video. Cost: one new pinned dep (`@aws-sdk/s3-presigned-post`), three new port methods, bucket CORS config (ops), about 250 lines over the multipart route. Rejected alternative: multipart through the API (10 MiB photos, 50 MB videos), which rejects many real videos and buffers up to 50 MB per request. |
| P2 | Allowed media | Photo: jpg, png, webp, max 10 MiB. Video: mp4 and mov (ISO BMFF `ftyp` at bytes 4-8, brands `isom`, `iso2`, `mp41`, `mp42`, `avc1`, `qt  `), max 150 MiB (`PROOF_VIDEO_MAX_BYTES`, constant not env). No webm, no pdf. Sniffed server-side at confirm; the declared content type only gates the presign. |
| P3 | One file per proof | `SponsorshipProof` stays 1:1 with the auction and holds one media key. Resubmission replaces the key (old object deleted best-effort). Multiple files is a follow-up. |
| P4 | Who and when may upload | Authenticated athlete who owns the auction's race entry; not banned; `outcome = AWAITING_PROOF`; `now >= raceDate` (`race_not_started`, same start-time comparison as HYR-21); `now <= proofDeadlineAt` (`proof_deadline_passed`). Replaceable while the proof is `PENDING` or `REJECTED`; locked once `APPROVED` (`proof_already_approved`; nothing sets `APPROVED` until HYR-28, the guard is in place for it). |
| P5 | Auction state on approve (moved to HYR-28, D2) | The new `AuctionOutcome` value `PROOF_APPROVED` ("captured, proof good, payout due") and the approve transaction (proof `PENDING -> APPROVED` plus auction CAS `AWAITING_PROOF -> PROOF_APPROVED`) are added by HYR-28. HYR-13 does not touch `AuctionOutcome`. HYR-14 selects `PROOF_APPROVED`. Submit leaves the auction in `AWAITING_PROOF`. |
| P6 | Rejection and the deadline | Rejected proof keeps `AWAITING_PROOF`; athlete may resubmit until `proofDeadlineAt`. After the deadline a rejected proof is final for HYR-13. Any grace after a late rejection is decided in HYR-15 (D5). |
| P7 | Expiry selection query (kept, for HYR-15) | HYR-13 does not run the job. It adds one db method, `findExpirable`, used later by HYR-15: `outcome = AWAITING_PROOF AND proofDeadlineAt <= now AND (no proof OR reviewStatus = REJECTED)`. A `PENDING` proof submitted before the deadline is never expired by the clock; staff (HYR-28) must decide. |
| P8 | Staff review (moved to HYR-28, D2) | List/detail/approve/reject, signed view URL, CAS on echoed `submittedAt`, reviewer id and rejection reason handling are all HYR-28. The columns they need (`rejectionReason`, existing `reviewedBy`, `reviewedAt`, `reviewStatus`) are created here by P9 so HYR-28 needs no further proof-table migration. |
| P9 | Schema | `sponsorship_proofs`: rename `media_url -> media_key` (existing values kept; table never written), add `media_kind` (`PHOTO`/`VIDEO`), `content_type`, `size_bytes`, `rejection_reason` (nullable). `media_kind` as a Prisma enum `ProofMediaKind`. No new table, no change to `auction_outcome`. |
| P10 | Key format and brand | `sponsorship-proofs/<auctionId>/<uuid>.<ext>` with `SponsorshipProofKey` brand, `sponsorshipProofKey()` validating constructor and `buildSponsorshipProofKey(auctionId, extension)` in `src/common/sponsorship-proof-key.ts`, added to `StorageKey`. Presign issues the key; confirm accepts only a key that matches the pattern and the auction id in the path (athlete cannot confirm another auction's object or a pre-existing key). New id brand `SponsorshipProofId`. |
| P11 | Orphans | An object uploaded but never confirmed is an orphan. Mitigation now: one storage object per presign is only usable for 15 min and confirm deletes the old key. Real cleanup is a bucket lifecycle rule or sweep job, a follow-up (HYR-21 has the same open item). |
| P12 | Throttling | `@Throttle` 10 presigns/min and 10 confirms/min per athlete, same shape as HYR-21. |
| P13 | Athlete read model | `GET /athlete/proofs` returns the athlete's `AWAITING_PROOF` auctions with `{auctionId, zone, race name/date, proofDeadlineAt, proof: null or {status, kind, submittedAt, rejectionReason}}`. HYR-28 widens the filter to include `PROOF_APPROVED`. No media URL for the athlete in this ticket. Bidder and bid amounts are never exposed. |
| P14 | Usecase layer | Yes for submit (`src/proofs/usecases/submit-proof/`: eligibility, key check, sniff, row write, old key cleanup). Presign is small enough to stay in `SponsorshipProofService`. Existing `SponsorshipProofService`/`Db` stay as thin read layer. The review usecase belongs to HYR-28. |
| P15 | Grill step | `grill-me` is interactive and no user was reachable; the planner stress-tested these branches itself: confirm without upload (HEAD 404 -> `proof_object_missing`), oversize object (HEAD length over cap, delete), type spoof (sniff fails, delete), double confirm race (CAS on `submittedAt`/unique `auction_id` -> `proof_state_changed`), banned athlete, auction left `AWAITING_PROOF` after `PAYMENT_FAILED` handover (not eligible), multi-day races (D3). |

## 4. API (backend contract)

All athlete routes: `JwtAuthGuard`, `@CurrentAthleteId()`. Errors are snake_case codes through the existing `DomainError` filter.

- `POST /athlete/auctions/:auctionId/proof/upload-url` body `{ contentType: string, sizeBytes: number }` -> 201 `{ key, url, fields, expiresAt }`. Checks P4 eligibility and declared type/size against P2. Errors: `auction_not_found` (404, also when not own), `athlete_banned` (403), `proof_not_awaiting` (409), `race_not_started` (409), `proof_deadline_passed` (409), `proof_already_approved` (409), `proof_media_type_unsupported` (400), `proof_media_too_large` (400).
- `POST /athlete/auctions/:auctionId/proof` body `{ key }` -> 201 `{ status: 'PENDING', submittedAt }`. Re-checks P4, verifies key shape and auction path, HEAD size, sniffs first 64 bytes, upserts the row (CAS), deletes the replaced key. Extra errors: `proof_key_invalid` (400), `proof_object_missing` (409), `proof_media_type_unsupported` (400, object deleted), `proof_media_too_large` (400, object deleted), `proof_state_changed` (409).
- `GET /athlete/proofs` -> `{ items }` per P13.

## 5. Architecture

```
AthleteProofController -> SponsorshipProofService -> SubmitProofUsecase -> SubmitProofUsecaseDb
                                                  -> DocumentStorage (presignedPost, head, readRange, delete)
```

- Services never import Prisma; dbs return raw rows; domain errors thrown in services/usecases only.
- Eligibility data for submit comes from one db read: auction outcome, `proofDeadlineAt`, `raceEntry.raceDate`, athlete id and ban flag, existing proof (id, status, key, submittedAt).
- `DocumentStorage` port gains `createUploadPost(key, contentType, maxBytes, expiresInSeconds)`, `head(key): { sizeBytes } | null`, `readRange(key, bytes): Buffer`. HEAD and ranged read live in the adapter, so no S3 import leaks.
- Sniffer: add `detectProofMedia(buffer)` returning `{ kind, extension, contentType }` (photo reuses `detectDocumentType` minus pdf).

## 6. Web (athlete)

- Page `/account/proofs` (AuthGate) listing own awaiting items with deadline countdown, status badge, rejection reason.
- `ProofUploadForm.svelte`: file input (`accept` image/*, video/mp4, video/quicktime), client-side pre-check (type, size) mirrors server constants through `shared/`, progress via `XMLHttpRequest.upload` for the direct POST, then confirm. Error copy map for the codes above, same style as `result-errors.ts`.
- API client + authed wrapper mirroring `results/result-submit-api.ts`.
- Link from `/account/entries` or nav. No staff UI.
- Mobile first: athletes upload from a phone right after the race.

## 7. Testing

Unit: sniffer (mp4/mov brands, spoofed jpg, truncated), key brand, usecase branches nested `describe` per condition, controllers with guard, db specs with Prisma mocked like existing `*.db.spec.ts`. Integration (`*.int.spec.ts`): concurrent create and stale-CAS replace; `findExpirable` selection query. Web: component and client unit specs. Storage adapter spec with S3 client mocked; manual MinIO check for presigned POST and CORS in the plan.

## 8. Risks

- Presigned POST + CORS against MinIO locally and the real bucket in prod: must be configured (ops task in the plan, verified manually).
- Video playback for staff (HYR-28): HEVC `.mov` may not play in all browsers; staff downloads via signed URL, and the presign sets `Content-Disposition: attachment` to match `put`.
- Large uploads on mobile networks: no resumable upload; a failed upload is retried from scratch.
- Race start vs race end: a multi-day or late-wave race makes `raceDate + 48h` shorter than 48h after finish (D3).
- `AWAITING_PROOF` auctions from before HYR-12 with null `proofDeadlineAt`: a null deadline on an `AWAITING_PROOF` auction is a data anomaly; reject with `proof_not_awaiting` and log `error`.

## 9. Decisions and follow-up tickets

Decisions (confirmed by the user, no open questions)
- D1 (P1) Direct-to-storage presigned POST, not multipart through the API.
- D2 (P5, P8) New `PROOF_APPROVED` outcome, but staff review (list/detail/approve/reject) and the outcome and its transition move to the existing ticket HYR-28 (staff manual review queue). HYR-14 (payout) depends on HYR-28.
- D3 Deadline stays `raceDate + 48h` from race start (HYR-12 formula unchanged).
- D4 HYR-13 is athlete-side only: schema, storage presign, submit/read API, athlete web.
- D5 (P6) Expiry, refund, reminders and any grace after a post-deadline rejection belong to HYR-15. HYR-13 only provides `findExpirable` (P7).
- D6 Existing tickets cover staff review (HYR-28), payout (HYR-14) and expiry (HYR-15); no new ticket needed for them.

Follow-ups
1. HYR-28: staff review API and web, `PROOF_APPROVED` enum value and approve transaction, widening athlete read filter to `PROOF_APPROVED`, staff queue pagination beyond 50.
2. HYR-14: payout consumes `PROOF_APPROVED`.
3. HYR-15: expiry job using `findExpirable`, auto-refund, processing fee retained, reminders at deadline minus 12h, strike policy, grace after late rejection.
4. New ticket: proof notifications (approved/rejected to athlete, bidder "proof received") with new `NotificationKind` values.
5. New ticket: orphaned upload cleanup (bucket lifecycle rule or sweep), covers HYR-21 photos too.
6. New ticket (or fold into S2 ops note): bucket CORS and prod config runbook.
7. New ticket: multiple media per proof and resumable uploads.

## 10. Size and slicing

Estimates include tests, migration and docs. Hard cap 800 lines per PR.

| Slice | Layer / actor | Depends on | Est. lines |
|---|---|---|---|
| S0 docs | docs | none | spec and plan only |
| S1 schema + brands + sniffer + limits | schema, common | S0 | 270 |
| S2 storage presign port + S3 adapter | backend, infra | S1 | 260 |
| S3 athlete submit + read API | backend, athlete | S1, S2 | 720 |
| S4 athlete web | web, athlete | S3 | 620 |

Total about 1,900 lines in 4 code PRs plus the docs PR, stacked S1 -> S2 -> S3 -> S4. Web (S4) can start against the section 4 contract with a stubbed API once S1 merges.

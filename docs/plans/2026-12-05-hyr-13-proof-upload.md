# HYR-13 Proof Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A winning athlete uploads one photo or video proving sponsor placement before `proofDeadlineAt`; the proof is stored as `PENDING` for staff review. Staff review and the payout-due state belong to HYR-28 and HYR-14.

**Architecture:** Direct-to-storage upload (presigned POST, then confirm with server-side sniffing), a `submit-proof` usecase under `src/proofs/usecases/`, athlete web page on top of the athlete API. No staff endpoints and no new auction outcome in this ticket.

**Tech Stack:** NestJS 12 ESM, Vitest, Prisma 6.19.3, `@aws-sdk/client-s3` (existing), `@aws-sdk/s3-presigned-post` (new, exact pin), SvelteKit web workspace.

**Spec:** `docs/specs/2026-12-05-hyr-13-proof-upload-design.md` (decisions P1-P15 and D1-D6, no open questions).

## Proposed ticket split (read first)

Total about 1,900 lines, over the 800 cap and spanning schema, backend (athlete) and web. Split into stacked, independently mergeable PRs. Sub-tickets to create under HYR-13 (names suggested):

| Slice | Branch | Layer / actor | Depends on | Est. lines | Tasks |
|---|---|---|---|---|---|
| S0 docs | `hyr-13` | docs | none | spec + plan | none |
| S1 schema + contract | `hyr-13-a` | schema, common | S0 | 270 | 1-3 |
| S2 storage presign | `hyr-13-b` | backend infra | S1 | 260 | 4-5 |
| S3 athlete submit + read API | `hyr-13-c` | backend, athlete | S1, S2 | 720 | 6-9 |
| S4 athlete web | `hyr-13-d` | web, athlete | S3 | 620 | 10-12 |

Parallelism: S1 then S2, then S3 (needs S2), then S4 (needs S3). Backend S2/S3 and web S4 are independent once the S3 contract is fixed. Backend and web are independent once the S3 HTTP contract (spec section 4) is fixed: web can start against the contract with a stubbed API as soon as S1 merges, and wire to the real endpoints after S3.

Branch names follow the zero-padded rule (`hyr-13`); conventional commits; commits end with the Co-Authored-By line from the session reminder. Stage and stop before committing implementation work (user runs `/crit`). Move Linear HYR-13 to In Progress when starting, In Review when staged.

Moved out of this ticket (spec section 9): staff review list/detail/approve/reject and the `PROOF_APPROVED` outcome and transition go to HYR-28 (HYR-14 payout depends on it); expiry, refund, reminders and post-rejection grace go to HYR-15 (consumes `findExpirable` from Task 8). Other follow-ups: notifications, orphan cleanup, bucket CORS runbook, multi-media.


## Global Constraints

- Hexagonal split: `*.service.ts` / `*.usecase.ts` never import `@prisma/client` or `src/prisma/` (dependency-cruiser enforces: `npm run lint:arch`); `*.db.ts` / `*.usecase.db.ts` are the only ORM files; no domain throws in db files.
- Call direction controller -> service -> usecase -> usecase db. Usecases never call back into the service.
- Explicit return types on every function; no single-letter names (except `i/j/k` in indexed loops); braces on every `if`; blank line before `if/for/while/return/throw` unless first in block; no nested function declarations; no `!!`; constructor injected deps `private readonly`; numeric separators on literals of 5+ digits (`150 * 1_048_576` written as `157_286_400`); no barrel files; no comments unless a non-obvious why.
- Branded types for ids and keys; cast to a brand only in `*.db.ts` and the storage adapter, never in services.
- Errors: `DomainError` subclasses with snake_case codes; human message to `Logger` (`warn` for not-found) at the throw site.
- DB naming: snake_case via `@map`/`@@map`; hand-written SQL uses mapped names; native ESM, `.js` extensions on relative imports in the existing files' style (match neighbours).
- Dependencies pinned to exact versions (no `^`/`~`); install then rewrite the package.json entry; read the resolved version from `package-lock.json`.
- Jest/Vitest structure: nested `describe` per condition (`when ...`), short `it` titles stating the outcome, shared setup in that describe's `beforeEach`.
- Env/config: `AUCTION_SCHEDULER_ENABLED`-style booleans exist; new constants for proof limits live in code, not env (spec P2).
- Spec/plan paths: `docs/specs/`, `docs/plans/` (not `docs/superpowers/`).
- Verification gate before staging each slice: `npm run verify:fast` and, for slices touching Prisma queries, `npm run test:integration`.

## File Structure

Backend
- `prisma/schema.prisma` (modify), `prisma/migrations/20261205120000_proof_upload/migration.sql` (create)
- `src/common/ids.ts` (modify: `SponsorshipProofId`), `src/common/sponsorship-proof-key.ts` (create), `src/common/proof-media-limits.ts` (create), `src/common/proof-media-sniffer.ts` (create), `src/common/sponsorship-proof-status.ts` (create, `as const` status literals)
- `src/storage/document-storage.ts` (modify), `src/storage/s3-document-storage.ts` (modify)
- `src/proofs/sponsorship-proof.service.ts`, `.db.ts` (modify: presign, read model), `src/proofs/proofs.module.ts` (modify)
- `src/proofs/usecases/submit-proof/{submit-proof.usecase.ts, submit-proof.usecase.db.ts, submit-proof-input.ts, submit-proof.module.ts}` (create)
- `src/proofs/athlete-proof.controller.ts`, `src/proofs/dto/*.ts` (create)

Web
- `web/src/routes/account/proofs/+page.svelte` (create)
- `web/src/lib/proofs/{proof-types.ts, proof-api.ts, authed-proof-api.ts, proof-errors.ts, proof-media-check.ts, direct-upload.ts, ProofUploadForm.svelte, ProofList.svelte}` and specs (create)
- `shared/` proof media constants (create or extend, mirror how `shared` exports body-zone constants)

---

# Slice S1: schema and contract (branch `hyr-13-a`)

### Task 1: Migration and Prisma schema

**Files:**
- Modify: `prisma/schema.prisma` (`SponsorshipProof`, new `ProofMediaKind`)
- Create: `prisma/migrations/20261205120000_proof_upload/migration.sql`
- Test: `src/proofs/sponsorship-proof.db.int.spec.ts` (create)

**Interfaces:**
- Produces: Prisma `SponsorshipProof { mediaKey, mediaKind, contentType, sizeBytes, rejectionReason }`, enum `ProofMediaKind { PHOTO VIDEO }`. No `AuctionOutcome` change (`PROOF_APPROVED` is added by HYR-28).

- [ ] **Step 1: Write the failing integration test** that creates an auction fixture, inserts a `SponsorshipProof` with the new columns and reads it back (mirror an existing `*.db.int.spec.ts` fixture helper from `src/testing/`).
- [ ] **Step 2: Run** `npm run test:integration -- sponsorship-proof.db.int` and see it fail on unknown columns.
- [ ] **Step 3: Edit the schema**

```prisma
enum ProofMediaKind {
  PHOTO
  VIDEO

  @@map("proof_media_kind")
}

model SponsorshipProof {
  id              String            @id @default(cuid())
  auctionId       String            @unique @map("auction_id")
  mediaKey        String            @map("media_key")
  mediaKind       ProofMediaKind    @map("media_kind")
  contentType     String            @map("content_type")
  sizeBytes       Int               @map("size_bytes")
  submittedAt     DateTime          @default(now()) @map("submitted_at") @db.Timestamptz(3)
  reviewStatus    ProofReviewStatus @default(PENDING) @map("review_status")
  rejectionReason String?           @map("rejection_reason")
  reviewedBy      String?           @map("reviewed_by")
  reviewedAt      DateTime?         @map("reviewed_at") @db.Timestamptz(3)

  auction Auction @relation(fields: [auctionId], references: [id])

  @@index([reviewStatus, submittedAt])
  @@map("sponsorship_proofs")
}
```

- [ ] **Step 4: Hand-write the migration** (table was never written, so new NOT NULL columns need defaults only for safety on dev rows):

```sql
CREATE TYPE "proof_media_kind" AS ENUM ('PHOTO', 'VIDEO');
ALTER TABLE "sponsorship_proofs" RENAME COLUMN "media_url" TO "media_key";
ALTER TABLE "sponsorship_proofs"
  ADD COLUMN "media_kind" "proof_media_kind" NOT NULL DEFAULT 'PHOTO',
  ADD COLUMN "content_type" TEXT NOT NULL DEFAULT 'image/jpeg',
  ADD COLUMN "size_bytes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "rejection_reason" TEXT;
ALTER TABLE "sponsorship_proofs"
  ALTER COLUMN "media_kind" DROP DEFAULT,
  ALTER COLUMN "content_type" DROP DEFAULT,
  ALTER COLUMN "size_bytes" DROP DEFAULT;
CREATE INDEX "sponsorship_proofs_review_status_submitted_at_idx" ON "sponsorship_proofs"("review_status", "submitted_at");
```


- [ ] **Step 5:** `npx prisma migrate dev` against the local DB (port 5435), `npx prisma generate`, rerun the int test: PASS.
- [ ] **Step 6: Stage** (no commit; user runs `/crit`). Suggested message when approved: `feat(proofs): add proof media columns`.

### Task 2: Brands, key builder, limits, status literals

**Files:**
- Modify: `src/common/ids.ts` (add `SponsorshipProofId` + `sponsorshipProofId()`)
- Create: `src/common/sponsorship-proof-key.ts`, `src/common/proof-media-limits.ts`, `src/common/sponsorship-proof-status.ts`
- Test: `src/common/sponsorship-proof-key.spec.ts`, extend `src/common/ids.spec.ts`

**Interfaces:**
- Produces:
  - `type SponsorshipProofKey = Brand<string, 'SponsorshipProofKey'>`; `type ProofMediaExtension = 'jpg' | 'png' | 'webp' | 'mp4' | 'mov'`
  - `SPONSORSHIP_PROOF_KEY_PATTERN = /^sponsorship-proofs\/([a-z0-9]+)\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov)$/`
  - `sponsorshipProofKey(value: string): SponsorshipProofKey` (throws `InvalidValueError('proof_key_invalid')`)
  - `buildSponsorshipProofKey(auctionId: AuctionId, extension: ProofMediaExtension): SponsorshipProofKey`
  - `auctionIdOfProofKey(key: SponsorshipProofKey): string`
  - `PROOF_PHOTO_MAX_BYTES = 10_485_760`, `PROOF_VIDEO_MAX_BYTES = 157_286_400`, `PROOF_UPLOAD_URL_TTL_SECONDS = 900`, `PROOF_SIGNED_URL_TTL_SECONDS = 300`
  - `SPONSORSHIP_PROOF_STATUS = { PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED' } as const`

- [ ] **Step 1: Write failing specs** modelled on `result-proof-key.spec.ts`:

```ts
describe('sponsorshipProofKey', () => {
  describe('when the value matches the pattern', () => {
    it('returns the branded key', () => {
      const key = 'sponsorship-proofs/ckabc123/123e4567-e89b-12d3-a456-426614174000.mp4';

      expect(sponsorshipProofKey(key)).toBe(key);
    });
  });

  describe('when the value has a bad extension or path', () => {
    it('throws proof_key_invalid', () => {
      expect(() => sponsorshipProofKey('sponsorship-proofs/x/y.exe')).toThrow('proof_key_invalid');
    });
  });
});

describe('buildSponsorshipProofKey', () => {
  it('embeds the auction id and extension', () => {
    const key = buildSponsorshipProofKey('ckabc123' as AuctionId, 'mov');

    expect(auctionIdOfProofKey(key)).toBe('ckabc123');
    expect(key.endsWith('.mov')).toBe(true);
  });
});
```

- [ ] **Step 2:** `npx vitest run src/common/sponsorship-proof-key.spec.ts` -> FAIL (module missing).
- [ ] **Step 3: Implement** by copying the `result-proof-key.ts` shape with the new prefix/pattern; `auctionIdOfProofKey` uses the pattern's first capture group.
- [ ] **Step 4:** run specs -> PASS. Add `SponsorshipProofId` to `ids.ts` following the existing `validatedId` style with code `sponsorship_proof_id_invalid`, with a spec case.
- [ ] **Step 5: Stage.** Message: `feat(proofs): add proof key brand and media limits`.

### Task 3: Proof media sniffer

**Files:**
- Create: `src/common/proof-media-sniffer.ts`
- Test: `src/common/proof-media-sniffer.spec.ts`

**Interfaces:**
- Consumes: `detectDocumentType` from `src/common/document-sniffer.ts`.
- Produces: `detectProofMedia(buffer: Buffer): DetectedProofMedia | null` where `DetectedProofMedia = { kind: 'PHOTO' | 'VIDEO'; extension: ProofMediaExtension; contentType: string }`.

- [ ] **Step 1: Write failing specs**

```ts
function ftyp(brand: string): Buffer {
  return Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftyp'), Buffer.from(brand), Buffer.alloc(16)]);
}

describe('detectProofMedia', () => {
  describe('when the buffer is an ISO BMFF file with an mp4 brand', () => {
    it.each(['isom', 'mp42', 'mp41', 'iso2', 'avc1'])('detects mp4 for brand %s', (brand) => {
      expect(detectProofMedia(ftyp(brand))).toEqual({ kind: 'VIDEO', extension: 'mp4', contentType: 'video/mp4' });
    });
  });

  describe('when the brand is qt', () => {
    it('detects mov', () => {
      expect(detectProofMedia(ftyp('qt  '))).toEqual({ kind: 'VIDEO', extension: 'mov', contentType: 'video/quicktime' });
    });
  });

  describe('when the buffer is a jpeg', () => {
    it('detects a photo', () => {
      expect(detectProofMedia(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.kind).toBe('PHOTO');
    });
  });

  describe('when the buffer is a pdf', () => {
    it('returns null', () => {
      expect(detectProofMedia(Buffer.from('%PDF-1.7'))).toBeNull();
    });
  });

  describe('when the buffer is shorter than a ftyp header', () => {
    it('returns null', () => {
      expect(detectProofMedia(Buffer.from('ftyp'))).toBeNull();
    });
  });
});
```

- [ ] **Step 2:** run -> FAIL. **Step 3: Implement**: photo = `detectDocumentType` result when extension is not `pdf`; video = `buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp'` then brand at 8-12 mapped via two constant sets (`MP4_BRANDS`, `MOV_BRAND = 'qt  '`); unknown brand -> null.
- [ ] **Step 4:** run -> PASS; `npm run verify:fast`. **Step 5: Stage.** Message: `feat(proofs): sniff photo and video proof media`.

---

# Slice S2: storage presign (branch `hyr-13-b`)

### Task 4: Storage port extension

**Files:**
- Modify: `src/storage/document-storage.ts`
- Test: type-level only here; behaviour tested in Task 5.

**Interfaces:**
- Produces:

```ts
export type UploadPost = { url: string; fields: Record<string, string> };

export type StorageKey = DocumentKey | ResultProofKey | SponsorshipProofKey;

abstract createUploadPost(key: StorageKey, contentType: string, maxBytes: number, expiresInSeconds: number): Promise<UploadPost>;
abstract head(key: StorageKey): Promise<{ sizeBytes: number } | null>;
abstract readRange(key: StorageKey, length: number): Promise<Buffer>;
```

- [ ] **Step 1:** update the abstract class and every in-repo implementer/fake (`grep -rn "DocumentStorage" src --include="*.ts"` for spec fakes; add the three methods as `vi.fn()` stubs there). **Step 2:** `npm run typecheck` -> PASS. **Step 3: Stage.**

### Task 5: S3 adapter implementation and manual MinIO check

**Files:**
- Modify: `src/storage/s3-document-storage.ts`, `package.json`, `package-lock.json`, `docker-compose.yml` (pin the MinIO image to a `RELEASE.*` tag if still unpinned; known open item from HYR-6)
- Create: `src/storage/s3-document-storage.spec.ts` (mock `S3Client.send` and `createPresignedPost`)

**Interfaces:**
- Consumes: Task 4 port. Produces: working `createUploadPost`, `head`, `readRange`.

- [ ] **Step 1: Install** `npm install @aws-sdk/s3-presigned-post` and rewrite the dependency to the exact resolved version, matching the installed `@aws-sdk/client-s3` minor.
- [ ] **Step 2: Write failing specs**: `createUploadPost` calls `createPresignedPost` with `Conditions: [['content-length-range', 1, maxBytes], ['eq', '$Content-Type', contentType]]`, `Fields: { 'Content-Type': contentType, 'Content-Disposition': 'attachment' }` and `Expires`; `head` returns `{ sizeBytes }` from `ContentLength` and `null` when the SDK throws `NotFound` (name `NotFound`, status 404) but rethrows other errors; `readRange` sends `Range: bytes=0-<length-1>` and concatenates the body stream to a Buffer.
- [ ] **Step 3:** run -> FAIL. **Step 4: Implement** with `HeadObjectCommand`, `GetObjectCommand` (`Body.transformToByteArray()`), and `createPresignedPost(this.client, {...})` using the key as `Key`.
- [ ] **Step 5:** run -> PASS; `npm run verify:fast`.
- [ ] **Step 6: Manual verification (not automated, record result in PR):** `docker compose up -d minio`; configure bucket CORS for the web origin (`POST`, header `*`, expose `ETag`); with a throwaway script (kept outside the repo) request a presign for a 1 MB file and POST it with `curl --form-string` fields plus `-F file=@...`; confirm 204, an oversize file is refused by the policy, and a wrong content type is refused. Document the CORS rule needed in `README.md` ops section. **Stage.** Message: `feat(storage): add presigned upload post, head and ranged read`.

---

# Slice S3: athlete submit and read API (branch `hyr-13-c`)

### Task 6: Submit usecase db

**Files:**
- Create: `src/proofs/usecases/submit-proof/submit-proof.usecase.db.ts`, `.db.spec.ts`, `.db.int.spec.ts`

**Interfaces:**
- Produces:

```ts
export type ProofSubmissionRecord = {
  auctionId: AuctionId;
  outcome: string;
  proofDeadlineAt: Date | null;
  raceDate: Date;
  athleteId: AthleteId;
  athleteIsBanned: boolean;
  existing: { id: SponsorshipProofId; status: string; mediaKey: SponsorshipProofKey; submittedAt: Date } | null;
};

findForSubmission(auctionId: AuctionId): Promise<ProofSubmissionRecord | null>;
createProof(input: { auctionId: AuctionId; mediaKey: SponsorshipProofKey; mediaKind: 'PHOTO' | 'VIDEO'; contentType: string; sizeBytes: number; at: Date }): Promise<boolean>;
replaceProof(input: { id: SponsorshipProofId; expectedSubmittedAt: Date; mediaKey: SponsorshipProofKey; mediaKind: ...; contentType: string; sizeBytes: number; at: Date }): Promise<number>;
```

`createProof` returns `false` on `P2002` (use `src/common/prisma-error-codes.ts`); `replaceProof` is `updateMany` where `{ id, submittedAt: expectedSubmittedAt, reviewStatus: { in: ['PENDING','REJECTED'] } }` setting `reviewStatus PENDING`, clearing `rejectionReason/reviewedBy/reviewedAt`, new `submittedAt = at`. Brand casts happen here.

- [ ] **Step 1:** write failing unit specs (Prisma mocked like existing `*.db.spec.ts`) for the where-clauses, P2002 handling, and an integration spec that races two `createProof` calls (one wins) and a `replaceProof` with a stale `expectedSubmittedAt` (returns 0).
- [ ] **Step 2:** run -> FAIL. **Step 3:** implement. **Step 4:** run unit + `npm run test:integration` -> PASS. **Step 5: Stage.**

### Task 7: Submit usecase (presign and confirm)

**Files:**
- Create: `src/proofs/usecases/submit-proof/submit-proof.usecase.ts`, `submit-proof-input.ts`, `submit-proof.module.ts`, `submit-proof.usecase.spec.ts`
- Modify: `src/proofs/sponsorship-proof.service.ts`, `src/proofs/proofs.module.ts`

**Interfaces:**
- Consumes: Task 3 `detectProofMedia`, Task 2 limits/keys, Task 4 port, Task 6 db.
- Produces:

```ts
requestUpload(input: { athleteId: AthleteId; auctionId: AuctionId; contentType: string; sizeBytes: number }): Promise<{ key: SponsorshipProofKey; url: string; fields: Record<string, string>; expiresAt: Date }>;
confirm(input: { athleteId: AthleteId; auctionId: AuctionId; key: string }): Promise<{ status: 'PENDING'; submittedAt: Date }>;
```

Both exposed on `SubmitProofUsecase` as `requestUpload` and `execute` (confirm); `SponsorshipProofService` delegates.

Behaviour (each its own nested `describe` in the spec): not found or not own -> `NotFoundError('auction_not_found')`; banned -> `ForbiddenError('athlete_banned')`; outcome not `AWAITING_PROOF` or null deadline -> `ConflictError('proof_not_awaiting')` (null deadline also `logger.error`); `now < raceDate` -> `ConflictError('race_not_started')`; `now > proofDeadlineAt` -> `ConflictError('proof_deadline_passed')`; existing APPROVED -> `ConflictError('proof_already_approved')`; declared type not in allowlist (`image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/quicktime`) -> `InvalidValueError('proof_media_type_unsupported')`; declared size over the kind's cap or `<= 0` -> `InvalidValueError('proof_media_too_large')`. Confirm: key fails pattern or its auction segment differs -> `InvalidValueError('proof_key_invalid')`; `storage.head` null -> `ConflictError('proof_object_missing')`; head size over cap for the sniffed kind -> delete object then `proof_media_too_large`; sniff null -> delete then `proof_media_type_unsupported`; write via create or `replaceProof` (CAS); lost CAS -> delete the new object, `ConflictError('proof_state_changed')`; success with old key -> delete old key quietly (warn on failure) and return `{ status: 'PENDING', submittedAt: now }`. If the confirmed key equals the existing key (double confirm), return the existing result without deleting.

- [ ] **Step 1: Write failing specs** for every branch above with fakes for db and storage, e.g.

```ts
describe('when the deadline has passed', () => {
  beforeEach(() => {
    db.findForSubmission.mockResolvedValue(record({ proofDeadlineAt: new Date('2026-12-01T00:00:00Z') }));
    vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
  });

  it('rejects with proof_deadline_passed', async () => {
    await expect(usecase.requestUpload(input)).rejects.toThrow('proof_deadline_passed');
  });
});
```

- [ ] **Step 2:** run -> FAIL. **Step 3: Implement** with a private `assertEligible(input, record, now)` shared by both methods (pattern in `SubmitRaceResultUsecase.assertEligible`), `Logger` warns at each throw, `deleteQuietly` helper. Presign: `buildSponsorshipProofKey(auctionId, extensionOf(contentType))`, `storage.createUploadPost(key, contentType, capFor(kind), PROOF_UPLOAD_URL_TTL_SECONDS)`.
- [ ] **Step 4:** wire `SubmitProofModule` into `ProofsModule`, import `StorageModule`. **Step 5:** run specs -> PASS; `npm run lint:arch` -> PASS. **Step 6: Stage.**

### Task 8: Athlete read model

**Files:**
- Modify: `src/proofs/sponsorship-proof.db.ts`, `sponsorship-proof.service.ts` and their specs
- Create: `src/proofs/sponsorship-proof.db.int.spec.ts` additions

**Interfaces:**
- Produces: `listOwnAwaiting(athleteId: AthleteId): Promise<OwnProofRecord[]>` on the db (auctions with `raceEntry.athleteId`, `outcome = AWAITING_PROOF`, ordered `proofDeadlineAt asc`, take 50, select zone, `raceEntry.raceDate`, race name via existing relation, `proofDeadlineAt`, proof status/kind/submittedAt/rejectionReason) and `SponsorshipProofService.listOwn(athleteId)`. Also add `findExpirable(now: Date, after: AuctionId | null, take: number)` implementing the spec P7 rule for the HYR-15 expiry job, with an int test covering: no proof expired, REJECTED expired, PENDING not expired, deadline in future not expired. Use `id: { gt: after }` paging (HYR-12 cursor gotcha), not `cursor + skip`.

- [ ] **Step 1:** failing unit + int specs. **Step 2:** run -> FAIL. **Step 3:** implement. **Step 4:** run -> PASS. **Step 5: Stage.**

### Task 9: Athlete controller and DTOs

**Files:**
- Create: `src/proofs/athlete-proof.controller.ts`, `src/proofs/dto/request-proof-upload.dto.ts`, `src/proofs/dto/confirm-proof.dto.ts`, `src/proofs/dto/auction-id-params.dto.ts`, `src/proofs/athlete-proof.controller.spec.ts`
- Modify: `src/proofs/proofs.module.ts` (controllers), `src/app.module.ts` only if `ProofsModule` is not yet imported (check)

**Interfaces:**
- Produces routes from spec section 4: `POST athlete/auctions/:auctionId/proof/upload-url`, `POST athlete/auctions/:auctionId/proof`, `GET athlete/proofs`. DTO validation: `contentType` `@IsString() @IsIn([...allowlist])`... keep the allowlist check in the usecase too; `sizeBytes` `@IsInt() @Min(1)`; `key` `@IsString() @Length(1, 200)`. `@Throttle({ default: { limit: 10, ttl: 60_000 } })` on both POSTs, `@UseGuards(JwtAuthGuard)`, `requireAthleteId` as in `RaceResultController`.

- [ ] **Step 1:** failing controller spec (guard present, athlete id passed through, 401 `invalid_token` when missing, DTO rejects bad input). **Step 2-4:** implement, run -> PASS. **Step 5:** `npm run verify:fast` and `npm run test:integration`. **Step 6: Stage.** Message: `feat(proofs): add athlete proof upload and status endpoints`.

---

# Slice S4: athlete web (branch `hyr-13-d`)

Consume the S3 contract (spec section 4). Use the `impeccable` and project web conventions already used in `web/src/lib/results/`. Mobile first.

### Task 10: Types, API client, error copy, media pre-check

**Files:**
- Create: `web/src/lib/proofs/proof-types.ts`, `proof-api.ts`, `authed-proof-api.ts`, `proof-errors.ts`, `proof-media-check.ts`, `direct-upload.ts` plus `.spec.ts` for each
- Modify: `shared/` (proof media allowlist and byte caps, same values as `src/common/proof-media-limits.ts`; add a contract spec like `body-zone-contract.spec.ts` asserting equality with the backend constants)

**Interfaces:**
- Produces: `ProofApi { listOwn(): Promise<ApiResult<{ items: OwnProof[] }>>; requestUpload(auctionId, { contentType, sizeBytes }): Promise<ApiResult<UploadTicket>>; confirm(auctionId, key): Promise<ApiResult<{ status: 'PENDING'; submittedAt: string }>> }` (model `ApiResult` on `web/src/lib/results/api-result.ts`); `checkProofMedia(file: { type: string; size: number }): 'ok' | 'type_unsupported' | 'too_large'`; `uploadDirect(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void): Promise<void>` using `XMLHttpRequest` (fetch has no upload progress), form fields first, file last; `proofErrorMessage(code: string, status?: number): string` covering every code in spec section 4 plus `request_failed`.

- [ ] **Step 1:** failing specs: `checkProofMedia` (jpeg 11 MiB too large, mp4 100 MiB ok, pdf unsupported), `proofErrorMessage` (each code non-empty and unknown code falls back), api client specs with mocked fetch (copy `result-submit-api.spec.ts` approach), `uploadDirect` with a fake XHR (progress callback fires, non-2xx rejects).
- [ ] **Step 2:** run `npm test --workspace web` -> FAIL. **Step 3:** implement. **Step 4:** run -> PASS. **Step 5: Stage.**

### Task 11: Components

**Files:**
- Create: `web/src/lib/proofs/ProofUploadForm.svelte`, `ProofList.svelte`, `deadline-label.ts` (time left formatting, tested), specs

**Interfaces:**
- `ProofUploadForm` props `{ auctionId: string; api: ProofApi; onSubmitted: () => void }`; flow: pick file -> `checkProofMedia` -> `requestUpload` -> `uploadDirect` with progress bar -> `confirm` -> `onSubmitted`. Disable while in flight; keep error text in an `aria-live` region; allow retry from the request step.
- `ProofList` props `{ items: OwnProof[]; api: ProofApi; onChanged: () => void }`; renders per item zone, race, countdown from `proofDeadlineAt`, status badge (none/pending/rejected with reason/approved), form for every status except APPROVED (PENDING is replaceable, spec P4) once the race has started and while the deadline has not passed; before race start show an "uploads open at race start" state.

- [ ] **Step 1:** failing component specs (follow `ResultSubmitForm.spec.ts`): wrong type shows message and never calls the API; happy path calls request -> upload -> confirm in order; confirm failure shows mapped message; approved items show no form; passed deadline shows no form.
- [ ] **Step 2-4:** implement, run -> PASS. **Step 5: Stage.**

### Task 12: Route and navigation

**Files:**
- Create: `web/src/routes/account/proofs/+page.svelte` (AuthGate, load on `session.status === 'authenticated'`, same pattern as `account/entries/+page.svelte`)
- Modify: the account navigation or entries page to link to `/account/proofs`

- [ ] **Step 1:** add the page and link; **Step 2:** `npm run verify:fast` (includes `typecheck:workspaces`, `npx svelte-kit sync` if lint needs it). **Step 3:** manual check with `/run` against local backend + MinIO: win an auction in dev data, upload a photo and a video, see PENDING in the proof list and the row in `sponsorship_proofs`; replace it and see the old object removed. Record in the PR. **Step 4: Stage.** Message: `feat(web): add athlete proof upload page`.

---

## Self-review

Spec coverage: P1 (tasks 4, 5, 7), P2 (2, 3, 7), P3 (6), P4 (7), P6 (grace and expiry to HYR-15), P7 (8), P9 (1), P10 (2, 7), P11 (follow-up), P12 (9), P13 (8, 9, 12), P14 (6, 7), web section (10-12). Staff review (old P5, P8) moved to HYR-28. Gaps: none in scope.

Size caveat: line estimates are planner approximations (tests included). If S3 trends over 800 during build, split Task 8 (read model + `findExpirable`) into its own slice; it has no dependency on Tasks 6-7.

Unverified assumptions to confirm during build: whether `ProofsModule` is already imported by `AppModule`; whether `shared/` currently carries backend/web constants (mirror `body-zone-contract.spec.ts`).

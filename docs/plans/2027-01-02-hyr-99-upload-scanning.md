# HYR-99 Upload Scanning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every athlete upload is sniffed by magic bytes, size and pixel limited, re-encoded (images), malware scanned through a pluggable scanner, and carries a scan status so unscanned or infected media is never served to staff.

**Architecture:** Ports (`ImageSanitizer`, `MediaScanner`) with adapters (`SharpImageSanitizer`, `ClamdMediaScanner`, `NoopMediaScanner`) live in a new `src/media/` module. A service-layer `MediaScanGate` applies the fail-closed or fail-open policy. Scan status is a Prisma enum column on the three media-bearing tables, enforced at the three signed-GET sites and at approve time.

**Tech Stack:** NestJS, Prisma, Vitest, `sharp` (exact pin), `node:net` for clamd, S3 via `DocumentStorage`.

**Spec:** `docs/specs/2027-01-02-hyr-99-upload-scanning-design.md`

## Global Constraints

- Hexagonal: `*.service.ts` and usecases never import Prisma, sharp or sockets; `*.db.ts` is the only Prisma importer; adapters are the only files importing sharp / `node:net`.
- Explicit return types everywhere; no single-letter variables; no `if` without braces; blank line before `if/for/while/return/throw`; no barrel files; `readonly` constructor params; numeric separators on literals of 5+ digits.
- Error codes are snake_case; human detail goes to `Logger` at the throw site.
- Dependencies exact-pinned (no `^`/`~`). Comments only for non-obvious why.
- Conventional commits; commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop before the final commit of each slice for the user's `/crit` review (global rule).
- Branch per ticket: lowercase key zero-padded (`hyr-99` style from Linear; use the ticket key of each slice).
- Tests: Vitest; nest a `describe` per condition (`when ...`), short `it` titles.
- Verify with the repo script (`npm run verify` if present, else `npm run lint && npx tsc -p tsconfig.typecheck.json && npx vitest run`).

---

## Proposed ticket split (read first)

Estimated total about 2,500 lines including tests, migration and docs. Exceeds the 800 cap, so five backend tickets plus one tiny web ticket. Each stays in one layer; all touch athlete upload paths, slice 3 also staff read/approve paths (one cohesive gate, kept together).

| Slice | Ticket title | Content | Est. lines | Depends on |
|---|---|---|---|---|
| S1 | HYR-99a sniffing, limits, sanitiser, multipart flows | Tasks 1-5 | ~650 | none |
| S2 | HYR-99b sanitise proof photos (presigned flow) | Tasks 6-7 | ~300 | S1 |
| S3 | HYR-99c scan status column and serve/approve gates | Tasks 8-11 | ~550 | none (can run parallel to S1/S2, see conflict note) |
| S4 | HYR-99d scanner port, clamd adapter, env, gate, wiring, runbook | Tasks 12-17 | ~780 | S1, S2, S3 |
| S5 | HYR-99e web: staff scan badge and error copy | Task 18 | ~80 | S3, S4 |

Conflict note: S1, S2, S3 and S4 all edit the three submit usecases. S1 and S3 can be built in parallel on separate branches but will conflict in the usecase files; recommended order is S1, S2, S3, S4 sequentially. S4 is the largest; if it overruns 800, move Task 17 (runbook, docker-compose, `.env.example`) to its own docs ticket.

Follow-up tickets to create (not in this plan): moderation flag/report-abuse (out of scope per user); HTTP provider scanner adapter; rescan job for `BYPASSED` rows (only writer of `INFECTED`/`PENDING`); orphan sweep for unreferenced upload-key objects; video metadata strip and dimension/duration limits; HEIC support; strike/trust signal on repeated `media_infected`.

Open decisions D1-D9 are in the spec section 8. The plan implements the recommended option for each; D1 (sync vs async) and D3 (delete vs retain infected) change the shape of S4 if overturned.

---

# S1: Sniffing, limits, sanitiser, multipart flows (HYR-99a)

### Task 1: Per-flow sniffers

**Files:**
- Modify: `src/common/document-sniffer.ts`
- Modify: `src/common/proof-media-sniffer.ts`
- Test: `src/common/document-sniffer.spec.ts`, `src/common/proof-media-sniffer.spec.ts`

**Interfaces:**
- Produces: `detectBibPhoto(buffer: Buffer): DetectedDocument | null` (jpg/png/webp only), `detectVerificationDocument(buffer: Buffer): DetectedDocument | null` (jpg/png/webp/pdf). `detectDocumentType` and `detectProofMedia` unchanged.

- [ ] **Step 1: Write failing tests** in `document-sniffer.spec.ts`:

```ts
describe('detectBibPhoto', () => {
  describe('when the bytes are a PDF', () => {
    it('returns null', () => {
      expect(detectBibPhoto(Buffer.from('%PDF-1.7 rest'))).toBeNull();
    });
  });

  describe('when the bytes are a JPEG', () => {
    it('returns jpg', () => {
      expect(detectBibPhoto(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.extension).toBe('jpg');
    });
  });
});

describe('detectVerificationDocument', () => {
  describe('when the bytes are a PDF', () => {
    it('returns pdf', () => {
      expect(detectVerificationDocument(Buffer.from('%PDF-1.7 rest'))?.extension).toBe('pdf');
    });
  });

  describe('when the bytes are an mp4', () => {
    it('returns null', () => {
      const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom')]);

      expect(detectVerificationDocument(mp4)).toBeNull();
    });
  });
});
```

- [ ] **Step 2:** Run `npx vitest run src/common/document-sniffer.spec.ts`. Expected: FAIL, exports missing.
- [ ] **Step 3: Implement** in `document-sniffer.ts`:

```ts
const BIB_PHOTO_EXTENSIONS: readonly DocumentExtension[] = ['jpg', 'png', 'webp'];

export function detectBibPhoto(buffer: Buffer): DetectedDocument | null {
  const detected = detectDocumentType(buffer);

  if (detected === null || !BIB_PHOTO_EXTENSIONS.includes(detected.extension)) {
    return null;
  }

  return detected;
}

export function detectVerificationDocument(buffer: Buffer): DetectedDocument | null {
  return detectDocumentType(buffer);
}
```

- [ ] **Step 4:** Rerun; PASS. Add a `proof-media-sniffer.spec.ts` case proving a PDF returns null from `detectProofMedia` if not already covered.
- [ ] **Step 5:** Commit `feat(media): add per-flow content sniffers`.

### Task 2: Image limits constants

**Files:**
- Modify: `src/common/proof-media-limits.ts`
- Test: `src/common/proof-media-contract.spec.ts` (extend existing contract spec)

**Interfaces:**
- Produces: `IMAGE_MAX_PIXELS = 50_000_000`, `IMAGE_MIN_SIDE_PX = 200`, `IMAGE_MAX_OUTPUT_SIDE_PX = 4_096`, `IMAGE_JPEG_QUALITY = 85`, `IMAGE_WEBP_QUALITY = 85`.

- [ ] **Step 1:** Add a contract test asserting the five values (pins them against accidental edits, mirrors how the file is tested today).
- [ ] **Step 2:** Run, FAIL. **Step 3:** add the constants. **Step 4:** PASS. **Step 5:** Commit `feat(media): add image dimension limits`.

### Task 3: ImageSanitizer port and sharp adapter

**Files:**
- Modify: `package.json`, `package-lock.json` (add `sharp`)
- Create: `src/media/image-sanitizer.ts`, `src/media/sharp-image-sanitizer.ts`, `src/media/media.module.ts`
- Test: `src/media/sharp-image-sanitizer.spec.ts`

**Interfaces:**
- Produces:

```ts
export type SanitizedImage = {
  body: Buffer;
  extension: 'jpg' | 'png' | 'webp';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
};

export abstract class ImageSanitizer {
  abstract sanitize(body: Buffer): Promise<SanitizedImage>;
}
```

  Throws `InvalidValueError` with `image_decode_failed`, `image_too_many_pixels`, `image_too_small`. `MediaModule` provides `{ provide: ImageSanitizer, useClass: SharpImageSanitizer }` and exports it.

- [ ] **Step 1:** `npm install sharp --save-exact`; confirm `package.json` has no caret; commit lockfile with it.
- [ ] **Step 2: Write failing tests** using real libvips fixtures built in the spec with `sharp({ create: { width, height, channels: 3, background: '#fff' } })`. Cases, each in its own `describe('when ...')`:
  - JPEG with EXIF GPS (built via `.withExif({ IFD0: { Copyright: 'x' } })` or `.withMetadata({ orientation: 6 })`): output has no `exif` in `sharp(output).metadata()`.
  - orientation 6: output width/height are swapped versus input (orientation baked).
  - 6,000 x 5,000 input: output longest side equals 4,096, aspect kept.
  - 100 x 100 input: rejects `image_too_small`.
  - bytes `ff d8 ff` followed by garbage: rejects `image_decode_failed`.
  - header claiming more than 50,000,000 pixels (PNG created 8,000 x 8,000 flat, about small on disk): rejects `image_too_many_pixels`.
  - small image input is never upscaled.
- [ ] **Step 3:** Run, FAIL. **Step 4: Implement** `SharpImageSanitizer`:
  - `const meta = await sharp(body, { limitInputPixels: IMAGE_MAX_PIXELS, failOn: 'error' }).metadata()` in try/catch mapping any error to `image_decode_failed` (log detail, rethrow coded error).
  - Check `meta.width * meta.height > IMAGE_MAX_PIXELS` first, then `Math.min(width, height) < IMAGE_MIN_SIDE_PX`.
  - Pipeline: `sharp(body, { limitInputPixels: IMAGE_MAX_PIXELS, animated: false, failOn: 'error' }).rotate().resize({ width: IMAGE_MAX_OUTPUT_SIDE_PX, height: IMAGE_MAX_OUTPUT_SIDE_PX, fit: 'inside', withoutEnlargement: true })`, then format by `meta.format` (`jpeg` with quality, `png`, `webp` with quality), `.toBuffer({ resolveWithObject: true })`. Never call `withMetadata`. Unsupported `meta.format` maps to `image_decode_failed`.
  - Call `sharp.cache(false)` once in the constructor to bound memory.
- [ ] **Step 5:** PASS, then commit `feat(media): add sharp image sanitiser`.

### Task 4: Wire sanitiser into the bib photo flow

**Files:**
- Modify: `src/race-results/usecases/submit-race-result/submit-race-result.usecase.ts` (replace `validatePhoto`, lines 95-119)
- Modify: `src/race-results/usecases/submit-race-result/submit-race-result.module.ts`, `src/race-results/race-results.module.ts` (import `MediaModule`)
- Test: `src/race-results/usecases/submit-race-result/submit-race-result.usecase.spec.ts` (create if absent; extend if present)

**Interfaces:**
- Consumes: `detectBibPhoto`, `ImageSanitizer.sanitize`.
- Produces: stored object is the sanitiser output; content type and key extension come from `SanitizedImage`.

- [ ] **Step 1: Failing tests:**
  - when the photo is a PDF: rejects `proof_photo_type_unsupported`, `storage.put` not called.
  - when the sanitiser rejects (`image_decode_failed`): error propagates, `put` not called.
  - when the photo is valid: `put` receives the sanitised buffer (not the input) with the sanitised content type, and key extension equals `SanitizedImage.extension`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** `validatePhoto` becomes async: size check, `detectBibPhoto`, then `await this.sanitizer.sanitize(photo)`; `ValidPhoto` built from the sanitised output. Inject `ImageSanitizer` (readonly). Update the `execute` call to `await`.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(race-results): sniff and re-encode bib photos`.

### Task 5: Wire sniffer and sanitiser into the verification document flow

**Files:**
- Modify: `src/races/usecases/submit-verification-document/submit-verification-document.usecase.ts` (`assertValidFile`, lines 81-97, and `execute`)
- Modify: `src/races/races.module.ts`, `src/races/usecases/submit-verification-document/submit-verification-document.module.ts` (import `MediaModule`)
- Test: `.../submit-verification-document.usecase.spec.ts`

**Interfaces:**
- Consumes: `detectVerificationDocument`, `ImageSanitizer`.

- [ ] **Step 1: Failing tests:** image document is stored sanitised with sanitised content type; PDF document is stored byte-for-byte unchanged and the sanitiser is never called (`expect(sanitizer.sanitize).not.toHaveBeenCalled()`); undecodable image rejects and nothing is stored; unsupported bytes reject `document_type_unsupported`.
- [ ] **Step 2:** FAIL. **Step 3:** after detection, if `extension !== 'pdf'` sanitise and use the output body, extension and content type for key and `put`; else keep the original. **Step 4:** PASS.
- [ ] **Step 5:** Run the slice verification. Commit `feat(races): sniff and re-encode verification documents`. Stage and stop for `/crit`.

---

# S2: Sanitise proof photos in the presigned flow (HYR-99b)

### Task 6: Storage read

**Files:**
- Modify: `src/storage/document-storage.ts`, `src/storage/s3-document-storage.ts`
- Test: `src/storage/s3-document-storage.spec.ts`

**Interfaces:**
- Produces on `DocumentStorage`:

```ts
abstract read(key: StorageKey, maxBytes: number): Promise<Buffer>;
abstract readStream(key: StorageKey): Promise<Readable>;
```

  `read` throws `storage_object_too_large` if `ContentLength` exceeds `maxBytes` or `storage_body_missing` if no body. `readStream` throws `storage_body_missing` if no body. (`readStream` is used by S4; add it here so the storage port changes once.)

- [ ] **Step 1: Failing tests** in the existing spec style (mock `client.send`): read returns bytes and sends `GetObjectCommand` with no Range; read rejects when `ContentLength > maxBytes`; readStream returns the body as `Readable`; both reject on missing body.
- [ ] **Step 2:** FAIL. **Step 3:** implement with `GetObjectCommand`, `transformToByteArray`, and `Body as Readable`. **Step 4:** PASS. **Step 5:** Commit `feat(storage): add object read and stream read`.

### Task 7: Proof photo confirm sanitises instead of copying

**Files:**
- Modify: `src/proofs/usecases/submit-proof/submit-proof.usecase.ts` (`execute` lines 100-123, `inspect` lines 183-209)
- Modify: `src/proofs/usecases/submit-proof/submit-proof.module.ts` (import `MediaModule`)
- Test: `src/proofs/usecases/submit-proof/submit-proof.usecase.spec.ts`

**Interfaces:**
- Consumes: `DocumentStorage.read`, `ImageSanitizer.sanitize`, `DocumentStorage.put`.
- Produces: for `PHOTO`, `execute` writes the sanitised bytes to `storedKey` with `put` (no `copy`), and `InspectedObject.sizeBytes` is the sanitised length and `media.contentType` the sanitised content type. For `VIDEO`, behaviour is unchanged (`copy`).

- [ ] **Step 1: Failing tests** (describe per condition):
  - when the object is a photo: `read` called with the photo cap, `sanitize` called, `put` called on the new key with sanitised bytes, `copy` not called, upload key deleted, recorded `sizeBytes` equals sanitised length.
  - when sanitising fails: upload key deleted, no row written, error propagates.
  - when the object is a video: `copy` called, `read` and `sanitize` not called.
  - when the sanitised extension differs from the declared one (cannot happen for same-format output; assert the key uses the sanitised extension).
- [ ] **Step 2:** FAIL. **Step 3:** branch `execute` on `uploaded.media.kind`. Photo path: `read(uploadKey, PROOF_PHOTO_MAX_BYTES)`, sanitise, `put(storedKey, body, contentType)`; on any failure `deleteQuietly(uploadKey)` and `deleteQuietly(storedKey)`. Drop the second `inspectCopy` pass for photos (bytes are ours, not re-read from S3); keep it for videos. Keep `head` and 64-byte sniff as the first gate for both.
- [ ] **Step 4:** PASS; run verification. **Step 5:** Commit `feat(proofs): re-encode proof photos on confirm`. Stage and stop for `/crit`.

---

# S3: Scan status column and gates (HYR-99c)

### Task 8: Status const, helper and migration

**Files:**
- Create: `src/common/media-scan-status.ts`, `src/common/media-scan-status.spec.ts`
- Modify: `prisma/schema.prisma` (enum `MediaScanStatus @@map("media_scan_status")`; `SponsorshipProof.scanStatus @default(PENDING) @map("scan_status")`; `RaceResult.proofPhotoScanStatus @default(PENDING) @map("proof_photo_scan_status")`; `RaceEntry.verificationDocumentScanStatus MediaScanStatus? @map("verification_document_scan_status")`)
- Create: `prisma/migrations/20270102100000_add_media_scan_status/migration.sql`

**Interfaces:**
- Produces:

```ts
export const MEDIA_SCAN_STATUS = { PENDING: 'PENDING', CLEAN: 'CLEAN', INFECTED: 'INFECTED', BYPASSED: 'BYPASSED' } as const;
export type MediaScanStatusCode = (typeof MEDIA_SCAN_STATUS)[keyof typeof MEDIA_SCAN_STATUS];
export const SERVABLE_SCAN_STATUSES: readonly MediaScanStatusCode[] = ['CLEAN', 'BYPASSED'];
export function isServableScanStatus(status: MediaScanStatusCode | null): boolean;
```

  `null` is not servable.

- [ ] **Step 1:** Failing spec: CLEAN and BYPASSED servable; PENDING, INFECTED, null not.
- [ ] **Step 2:** FAIL, implement, PASS.
- [ ] **Step 3:** Edit schema, run `npx prisma migrate dev --create-only --name add_media_scan_status`, then hand-edit the SQL: after the generated `ADD COLUMN`s add `UPDATE "sponsorship_proofs" SET "scan_status" = 'BYPASSED'; UPDATE "race_results" SET "proof_photo_scan_status" = 'BYPASSED'; UPDATE "race_entries" SET "verification_document_scan_status" = 'BYPASSED' WHERE "verification_document_key" IS NOT NULL;`. One-line comment in the SQL: existing rows were never scanned and are already in staff review, so they must stay reachable. Run `npx prisma generate` and `npx prisma migrate deploy` against the local DB.
- [ ] **Step 4:** Commit `feat(media): add scan status enum and columns`.

### Task 9: Submit flows write status

**Files:**
- Modify: `submit-proof.usecase.db.ts`, `submit-race-result.usecase.db.ts`, `submit-verification-document.usecase.db.ts` (accept and write the status on create/replace/markSubmitted; verification doc resets status on replacement), and the three usecases to pass `MEDIA_SCAN_STATUS.BYPASSED` for now.
- Test: the three usecase specs and the existing `*.db.spec.ts` / `sponsorship-proof.db.int.spec.ts` (assert the column is written).

**Interfaces:**
- Produces: `scanStatus: MediaScanStatusCode` field on `createProof`/`replaceProof`, `createResult`/`updateResult`, `markSubmitted` inputs. S4 replaces the constant with the gate result.

- [ ] **Step 1:** Failing tests per db method: the Prisma call data contains the status. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** Commit `feat(media): record scan status on submit`.

### Task 10: Serve gates at the three signed-GET sites

**Files:**
- Modify: `src/proofs/sponsorship-proof.db.ts` (`findByAuctionId` select `scanStatus`), `src/proofs/sponsorship-proof.service.ts` (`getMediaAccess`)
- Modify: `src/race-results/race-result.db.ts` (`findForStaff` select `proofPhotoScanStatus`), `src/race-results/race-result.service.ts` (`getStaffDetail`)
- Modify: `src/races/race-entry.db.ts` (`findDocumentKeyById` select status), `src/races/race-entry.service.ts` (`getDocumentAccess`)
- Test: the three `*.service.spec.ts`

**Interfaces:**
- Consumes: `isServableScanStatus`.
- Produces: `ConflictError('media_not_available')` from all three when status is not servable; `signedGetUrl` never called in that case.

- [ ] **Step 1: Failing tests,** per site: `describe('when the media scan status is PENDING')` and `INFECTED` expect `rejects.toThrow('media_not_available')` and `expect(storage.signedGetUrl).not.toHaveBeenCalled()`; `CLEAN` and `BYPASSED` still return a URL.
- [ ] **Step 2:** FAIL. **Step 3:** implement (`logger.warn` with id and status before the throw). **Step 4:** PASS. **Step 5:** Commit `feat(media): never sign urls for unscanned or infected media`.

### Task 11: Approve gates and staff list status

**Files:**
- Modify: `src/proofs/usecases/review-proof/review-proof.usecase.db.ts` (`approve` where clause adds `scanStatus: { in: [...SERVABLE_SCAN_STATUSES] }`), `src/race-results/usecases/review-race-result/*.db.ts`, `src/races/usecases/review-verification/review-verification.usecase.db.ts` (same for approve/verify)
- Modify: staff list db selects and response types to include `scanStatus` (`sponsorship-proof.db.ts` list, `race-result.db.ts` `listPending`, `race-entry.db.ts` awaiting review)
- Test: the three review db specs and `sponsorship-proof.db.int.spec.ts`

- [ ] **Step 1: Failing tests:** approve on a row with `PENDING` or `INFECTED` writes nothing and the usecase surfaces its existing state-changed conflict (`proof_state_changed` or the equivalent per flow); reject still succeeds; list rows include `scanStatus`. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS, run verification (staff audit coverage spec included). **Step 5:** Commit `feat(media): block approving unservable media`. Stage and stop for `/crit`.

---

# S4: Scanner port, clamd adapter, env, gate, wiring, runbook (HYR-99d)

### Task 12: ServiceUnavailableError and 503 mapping

**Files:**
- Modify: `src/common/domain-error.ts`, `src/common/domain-error.filter.ts` (add to `STATUS_BY_ERROR` as `HttpStatus.SERVICE_UNAVAILABLE` and `ERROR_LABEL_BY_STATUS` as `'Service Unavailable'`)
- Test: `src/common/domain-error.filter.spec.ts`

- [ ] **Step 1:** Failing spec: `new ServiceUnavailableError('media_scan_unavailable')` yields status 503 and message code. **Step 2:** FAIL. **Step 3:** add `export class ServiceUnavailableError extends DomainError {}` and the mappings. **Step 4:** PASS. **Step 5:** Commit `feat(common): map service unavailable domain error to 503`.

### Task 13: Env and scanner port

**Files:**
- Modify: `src/config/env.validation.ts` (fields `MEDIA_SCANNER_PROVIDER: 'none' | 'clamd' = 'none'` with `@IsIn`, `MEDIA_SCAN_FAIL_MODE: 'closed' | 'open' = 'closed'`, `CLAMD_HOST?`, `CLAMD_PORT = 3310`, `MEDIA_SCAN_TIMEOUT_MS = 60_000`; cross-check: provider `clamd` without `CLAMD_HOST` logs `Invalid environment variables: CLAMD_HOST` and throws `env_invalid`, same shape as the `MAIL_FROM` check at lines 299-303)
- Modify: `.env.example`
- Create: `src/media/media-scanner.ts`
- Test: `src/config/env.validation.spec.ts`

**Interfaces:**
- Produces:

```ts
export type ScanVerdict = { status: 'CLEAN' } | { status: 'INFECTED'; signature: string };

export class MediaScannerUnavailableError extends Error {}

export abstract class MediaScanner {
  abstract scan(input: Readable, sizeBytes: number): Promise<ScanVerdict>;
}
```

- [ ] **Step 1:** Failing env tests: defaults are `none`, `closed`, `3310`, `60_000`; `clamd` without host throws `env_invalid`; invalid fail mode throws. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** Commit `feat(config): add media scanner env`.

### Task 14: Clamd adapter

**Files:**
- Create: `src/media/clamd-media-scanner.ts`, `src/media/noop-media-scanner.ts`
- Test: `src/media/clamd-media-scanner.spec.ts` (fake clamd via `node:net` `createServer` on port 0), `src/media/noop-media-scanner.spec.ts`

**Interfaces:**
- Produces: `ClamdMediaScanner implements MediaScanner` (constructor takes `ConfigService`); `NoopMediaScanner` returns `{ status: 'CLEAN' }` without consuming the stream (destroys it).
- Protocol: send `zINSTREAM\0`, then per chunk a 4-byte big-endian length plus bytes (chunk at most 64 KiB), terminate with 4 zero bytes, read until `\0`. `stream: OK` is CLEAN; `stream: <sig> FOUND` is INFECTED with `signature`; anything else (`ERROR`, `INSTREAM size limit exceeded`) throws `MediaScannerUnavailableError`. Connect error and idle timeout (`MEDIA_SCAN_TIMEOUT_MS`) throw the same error; the socket is always destroyed.

- [ ] **Step 1: Failing tests** against the fake server: OK reply; FOUND reply with signature `Eicar-Test-Signature`; ERROR reply; size-limit reply; connection refused (closed port); server never replies (use a 50 ms timeout); chunk framing (server asserts command, lengths and terminator for a 150,000 byte payload).
- [ ] **Step 2:** FAIL. **Step 3:** implement with `node:net`, `stream.pipeline`-style backpressure, single settle guard. **Step 4:** PASS. **Step 5:** Commit `feat(media): add clamd scanner adapter`.

### Task 15: MediaScanGate and module wiring

**Files:**
- Create: `src/media/media-scan-gate.ts`, `src/media/media-scan-gate.spec.ts`
- Modify: `src/media/media.module.ts` (provider factory selecting `ClamdMediaScanner` or `NoopMediaScanner` by `MEDIA_SCANNER_PROVIDER`, modelled on `src/notifications/notifications.module.ts`; export `MediaScanGate`, `ImageSanitizer`)

**Interfaces:**
- Produces:

```ts
@Injectable()
export class MediaScanGate {
  scanOrBypass(input: Readable, sizeBytes: number, context: string): Promise<'CLEAN' | 'BYPASSED'>;
}
```

  Behaviour table from spec 3.4: provider `none` returns `BYPASSED` without calling the scanner; INFECTED throws `InvalidValueError('media_infected')` and logs signature and `context` at warn; `MediaScannerUnavailableError` with fail mode `closed` throws `ServiceUnavailableError('media_scan_unavailable')` (error log); with `open` returns `BYPASSED` (error log).

- [ ] **Step 1: Failing tests,** a `describe` per row of the table, including asserting the default config (no `MEDIA_SCAN_FAIL_MODE` set) behaves closed, and that non-scanner errors (programming errors) are rethrown, not treated as outages. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** Commit `feat(media): add fail-closed scan gate`.

### Task 16: Wire the gate into the three flows

**Files:**
- Modify: the three submit usecases (replace the `BYPASSED` constant from Task 9)
- Test: the three usecase specs

**Interfaces:**
- Consumes: `MediaScanGate.scanOrBypass`, `DocumentStorage.readStream`.
- Order: multipart flows `sniff -> gate(Readable.from(buffer)) -> sanitise -> put`; proof photo `head -> sniff -> read -> gate -> sanitise -> put`; proof video `head -> sniff -> gate(readStream) -> copy`. The returned status is persisted.

- [ ] **Step 1: Failing tests** per flow: infected rejects `media_infected`, nothing stored (multipart) or upload key deleted (proofs), no row; scanner unavailable and fail-closed rejects 503 code, nothing stored or row written, and for proofs the upload key is NOT deleted (retry allowed); fail-open persists `BYPASSED`; clean persists `CLEAN`. **Step 2:** FAIL. **Step 3:** implement; proofs keep the upload key on `ServiceUnavailableError` only. **Step 4:** PASS. **Step 5:** Commit `feat(media): scan uploads before storing`.

### Task 17: Runbook, compose, env docs

**Files:**
- Create: `docs/runbooks/media-scanning.md` (format of `docs/runbooks/strikes-and-bans.md`: numbered sections, tables, SQL, log lines)
- Modify: `docker-compose.yml` (add `clamav` service with an exact image tag under `profiles: ["scan"]`, port 3310, `CLAMD_CONF_StreamMaxLength=160M`), `.env.example` (commented scanner lines), `docs/runbooks/pre-deploy-checklist.md` (one line linking the runbook)

Runbook sections: 1 what is checked and in what order; 2 env var table with defaults; 3 enabling (deploy clamd, `StreamMaxLength` at least 160M for 150 MiB videos, `MAX` file size, set env, EICAR smoke test `curl`/upload steps); 4 fail-closed vs fail-open, when to flip, and that every open pass logs `media_scan_failed_open`; 5 log lines to grep (`media_infected`, `media_scan_unavailable`); 6 SQL to inspect `scan_status` counts per table and to list `BYPASSED` rows awaiting a future rescan; 7 known limits (PDF not re-encoded, video metadata retained, HEIC unsupported, orphan upload-key objects); 8 follow-ups.

- [ ] **Step 1:** Write the docs. **Step 2:** `docker compose --profile scan config` parses. **Step 3:** run the full verification, then commit `docs(media): add media scanning runbook`. Stage and stop for `/crit`.

---

# S5: Web badge and copy (HYR-99e)

### Task 18: Staff scan badge and error messages

**Files:**
- Modify: `web/src/lib/staff/staff-proof-types.ts`, `web/src/lib/staff/StaffMediaViewer.svelte`, `web/src/lib/proofs/proof-errors.ts`, `web/src/lib/proofs/proof-errors.spec.ts`
- Modify the equivalent race-result and verification staff components if present.

- [ ] **Step 1:** Failing spec: `proof-errors.ts` maps `media_infected`, `media_scan_unavailable`, `media_not_available`, `image_decode_failed`, `image_too_small`, `image_too_many_pixels` to user copy. **Step 2:** FAIL. **Step 3:** add copy and a badge in the staff viewer when `scanStatus` is not servable (disable the approve button). **Step 4:** `npm --prefix web run check` and web tests pass. **Step 5:** commit `feat(web): show media scan state to staff`.

---

## Self-review

- Spec coverage: sniffing (T1), limits (T2), sanitise and EXIF (T3-T5, T7), scanner port and adapter and fail modes (T13-T16), status and gates (T8-T11), runbook and env (T13, T17), 503 mapping (T12), web copy (T18). Moderation flag excluded by instruction.
- Type consistency: `SanitizedImage`, `MediaScanStatusCode`, `MediaScanGate.scanOrBypass`, `DocumentStorage.read/readStream` are defined in the task that introduces them and only consumed by later ones (S1 before S2 before S4).
- Known risk: the proof photo path in T7 changes `inspect` semantics (no second S3 re-read); keep the existing spec cases for video green. T16 ordering for fail-closed retry leaves upload-key objects orphaned by design (follow-up).
- Size risk: S4 near cap; move Task 17 out if needed.

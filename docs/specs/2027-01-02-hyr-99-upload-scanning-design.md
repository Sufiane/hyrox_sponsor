# HYR-99: upload content checks, sanitising and malware scanning (design)

Status: draft for approval. Plan: `docs/plans/2027-01-02-hyr-99-upload-scanning.md`.

## 1. Goal and scope

Ticket: uploads are scanned (ClamAV or provider) before reaching staff; infected files are rejected or quarantined; tests include scan failure behaviour (fail closed). Evidence cited: `src/common/proof-media-sniffer.ts` exists (type only).

In scope (user-limited to scanning): magic-byte sniffing, size and dimension limits, image re-encode with EXIF strip, a scanner port with a ClamAV adapter, scan status on uploads, serve and approve gates, runbook.

Out of scope, follow-up ticket: the ticket's moderation flag / report-abuse path (staff or users flagging media). Not designed here.

## 2. What exists today (verified in code)

Three upload flows, all athlete-authenticated, all with staff-only reads via signed GET URLs. No public endpoint serves any media (public-results, public-auctions and public-athletes modules never touch a storage key).

| Flow | Column | Transport | Where | Sniffing today | Limit today |
|---|---|---|---|---|---|
| Bib photo (race result proof photo) | `race_results.proof_photo_key` | multipart `PUT /race-entries/:id/result`, memory buffer | `submit-race-result.usecase.ts` | `detectDocumentType` on full buffer, jpg/png/webp via `includes` | 10 MiB (`MAX_DOCUMENT_BYTES`, multer `fileSize`) |
| Verification document | `race_entries.verification_document_key` | multipart, memory buffer | `submit-verification-document.usecase.ts` | `detectDocumentType`, jpg/png/webp/pdf | 10 MiB |
| Sponsorship proof (photo or video) | `sponsorship_proofs.media_key` | presigned S3 POST (`request upload` then `confirm`), server reads the object afterwards | `submit-proof.usecase.ts` | `detectProofMedia` on first 64 bytes via `readRange`; compared to key extension | photo 10 MiB, video 150 MiB (`proof-media-limits.ts`), enforced by POST policy `content-length-range` and re-checked by `head` |

Signed GET URL sites (the three serve points): `SponsorshipProofService.getMediaAccess`, `RaceResultService.getStaffDetail`, `RaceEntryService.getDocumentAccess`.

Client MIME is already not trusted for the multipart flows (only `file.buffer` is used). For proofs the client-declared content type selects the key extension and the POST policy, then the bytes are sniffed against that extension.

Gaps this ticket closes: header-only sniffing (a valid JPEG header followed by anything passes), no pixel limits (decompression bombs), EXIF/GPS retained, no malware scan, no status on rows.

## 3. Design

### 3.1 Sniffing (slice 1)

Keep `detectDocumentType` (magic bytes for jpg/png/webp/pdf) and `detectProofMedia` (adds mp4/mov ftyp brands). Add per-flow allowlists so each usecase states what it accepts instead of filtering ad hoc:

- `detectBibPhoto(buffer)`: jpg, png, webp.
- `detectVerificationDocument(buffer)`: jpg, png, webp, pdf.
- `detectProofMedia(buffer)`: unchanged contract.

Header sniffing stays as the cheap first gate (and is the only gate for video). For images the decode in 3.3 is the real validation: a file that sniffs as JPEG but does not decode is rejected with `image_decode_failed`. The sniffed type, never the client MIME, decides extension and stored `Content-Type`.

### 3.2 Limits (slice 1)

Bytes: unchanged (10 MiB photo and document, 150 MiB video). Images add, in `src/common/proof-media-limits.ts` (code constants, not env, same policy as the strike threshold):

- `IMAGE_MAX_PIXELS = 50_000_000` (checked from the header via `sharp().metadata()` before decode, and passed as `limitInputPixels`).
- `IMAGE_MIN_SIDE_PX = 200` (rejects 1x1 tracking pixels and unreadable bib photos).
- `IMAGE_MAX_OUTPUT_SIDE_PX = 4_096` (downscale, never upscale; bib numbers stay readable).

Video: byte cap only. Dimension and duration limits need ffprobe; out of scope, follow-up.

### 3.3 Re-encode and EXIF strip (slice 1 for multipart, slice 2 for proofs)

Library: `sharp` (latest 0.35.6 at time of writing, exact pin, verify the resolved version at install). It is the standard libvips binding, strips metadata on output by default, has prebuilt binaries for the Railpack Linux build, and exposes `limitInputPixels`. Rejected alternatives: `jimp` (pure JS, slow on 10 MB, weaker decode hardening), shelling out to `exiftool` (strips only, does not re-encode, extra binary).

Port and adapter (so usecases never import sharp and unit tests need no libvips):

- `ImageSanitizer` abstract class: `sanitize(body: Buffer): Promise<SanitizedImage>` returning `{ body, extension, contentType, width, height }`. Throws `InvalidValueError` with `image_decode_failed`, `image_too_many_pixels`, `image_too_small`.
- `SharpImageSanitizer` is the only file importing sharp. Pipeline: `sharp(body, { limitInputPixels, animated: false, failOn: 'error' }).rotate()` (bakes EXIF orientation before the tag is dropped), resize-inside to the max side without enlargement, output in the same format (jpeg quality 85, png, webp quality 85). No `withMetadata`, so EXIF, XMP, IPTC and ICC are dropped. Animated webp collapses to its first frame.

Fit by flow:

- Multipart (bib photo, verification document image): the server already holds the buffer. Sanitise before `storage.put`. Clean fit.
- PDF verification documents cannot be re-encoded. They are sniffed and scanned only. Limitation documented in the runbook. Open decision D5.
- Proofs photo (presigned): the object is already in S3 when `confirm` runs. Replace the current server-side `copy` with read-object, sanitise, `put` to the final key, delete the upload key. The 10 MiB photo cap keeps this in memory. The recorded `sizeBytes` and `contentType` come from the sanitised output, not from `head`. Cost: one extra S3 read per photo confirm. Acceptable; presigned upload still spares the API from proxying bytes in.
- Proofs video: no re-encode. Server-side `copy` stays. EXIF-like metadata (GPS atoms) stays in the file; staff-only access is the mitigation. Documented limitation.

Re-encoding is also content disarm and reconstruction: even with the scanner off or failing open, an image polyglot or embedded payload does not survive.

Order for images: sniff, scan original, sanitise, store. Scanning the original first catches known exploits aimed at the decoder before libvips parses the bytes.

### 3.4 Scanner port (slice 4)

```
abstract class MediaScanner {
  abstract scan(input: Readable, sizeBytes: number): Promise<ScanVerdict>;   // CLEAN | INFECTED(signature)
}
```

Errors from the scanner (unreachable, timeout, protocol `ERROR`, size limit) throw `MediaScannerUnavailableError`. The adapter never decides fail-open or closed.

Adapters:

- `ClamdMediaScanner`: clamd TCP `zINSTREAM` (length-prefixed chunks, zero terminator, parse `stream: OK`, `stream: <sig> FOUND`, `... ERROR`). Streams, so a 150 MiB video is never held in memory. Connect and idle timeouts from env. `INSTREAM size limit exceeded` maps to unavailable (a misconfigured `StreamMaxLength`, must be visible, not silently passed).
- `NoopMediaScanner`: used when disabled; returns CLEAN without reading the stream. Status recorded as `BYPASSED`, not `CLEAN`, so the difference stays queryable.
- HTTP provider adapter (clamav REST wrapper or commercial API): same port, follow-up ticket. The ticket wording "ClamAV or provider" is met by the port plus clamd now.

Gate (service layer, `MediaScanGate`, no ORM): `scanOrBypass(input, sizeBytes, context)` returns `CLEAN` or `BYPASSED`, or throws:

| Condition | Result |
|---|---|
| provider `none` | `BYPASSED` |
| verdict CLEAN | `CLEAN` |
| verdict INFECTED | `InvalidValueError('media_infected')` (400), log signature and ids at warn, object never persisted or deleted |
| scanner error, fail mode `closed` | `ServiceUnavailableError('media_scan_unavailable')` (new domain error, 503), logged at error, nothing persisted |
| scanner error, fail mode `open` | `BYPASSED`, logged at error each time |

New `ServiceUnavailableError` is added to `domain-error.ts` and mapped to 503 in `domain-error.filter.ts`.

Env (`src/config/env.validation.ts`, `.env.example`, runbook):

| Var | Default | Notes |
|---|---|---|
| `MEDIA_SCANNER_PROVIDER` | `none` | `none` or `clamd`. Same pattern as `MAIL_PROVIDER`. |
| `MEDIA_SCAN_FAIL_MODE` | `closed` | `closed` or `open`. Only matters when provider is not `none`. Default closed when enabled. |
| `CLAMD_HOST` | unset | required when provider is `clamd`, startup fails with `env_invalid` otherwise |
| `CLAMD_PORT` | `3310` | |
| `MEDIA_SCAN_TIMEOUT_MS` | `60_000` | connect and idle timeout per scan |

Default off keeps local dev, CI and current deployments unchanged. Turning it on is an explicit ops step in the runbook.

### 3.5 Scan status and gates (slice 3)

Prisma enum `media_scan_status`: `PENDING`, `CLEAN`, `INFECTED`, `BYPASSED`. Column on each of the three tables (`sponsorship_proofs.scan_status`, `race_results.proof_photo_scan_status`, `race_entries.verification_document_scan_status` nullable alongside a nullable key). DB default `PENDING` so any future write path that forgets to set it is blocked, not served. The migration backfills existing rows to `BYPASSED` (they were never scanned and are already in staff flows; blocking them would strand live reviews). Hand-written `UPDATE` in the migration, commented because it is not visible in the schema.

Servable means `CLEAN` or `BYPASSED`. Helper `isServableScanStatus` in `src/common/media-scan-status.ts`.

Gates:

1. The three signed-GET sites throw `ConflictError('media_not_available')` for `PENDING` or `INFECTED` (log the id and status). No signed URL is ever minted for them.
2. Staff review actions that approve (proof approve, race result approve, bib verification approve) include servable status in the guarded `where` of the existing optimistic update, so staff cannot approve media they cannot see. Reject stays allowed.
3. Staff list items expose `scanStatus` so the console can show a badge (web, follow-up slice).

Submit flows write the status returned by the gate. In slice 3 (before the scanner exists) they write `BYPASSED`; slice 4 swaps in the gate result. `INFECTED` and `PENDING` are written only by the follow-up rescan job (re-scan of `BYPASSED` rows when the scanner is enabled, and after signature updates). With synchronous scanning an infected upload is rejected before any row exists.

### 3.6 Where the scan runs

Synchronous in the request that accepts the file. Rationale: the athlete gets an immediate, specific error; no worker, no polling; fail-closed is a plain 503 the client can retry.

- Multipart flows: scan the buffer before `storage.put`. Infected or failed files are never stored.
- Proofs photo: after `head` and sniff, read the object, scan, sanitise, put to final key, delete upload key. Infected: delete the upload key (existing `inspectOrDelete` pattern) and reject. Scanner down and fail-closed: keep the upload key so the client can retry `confirm` with the same key (a 150 MiB video should not need re-uploading because clamd restarted), return 503. Unreferenced upload-key objects are an existing orphan class; a sweep is a follow-up.
- Proofs video: stream from S3 into the scanner, then `copy` as today.

Throttling and auth are unchanged (`SUBMIT_LIMIT` on multipart).

## 4. Error codes

New: `image_decode_failed`, `image_too_many_pixels`, `image_too_small`, `media_infected`, `media_scan_unavailable` (503), `media_not_available` (409). An approve blocked by scan status reuses the existing state-changed conflicts. All snake_case, detail goes to the logger. Existing codes kept: `proof_media_type_unsupported`, `proof_media_too_large`, `proof_photo_type_unsupported`, `proof_photo_too_large`, `document_type_unsupported`, `document_too_large`.

## 5. Architecture notes

- Hexagonal: usecases and services never import sharp, clamd sockets or Prisma. Adapters: `SharpImageSanitizer`, `ClamdMediaScanner`. Only `*.db.ts` files import Prisma; scan status reads and writes go through the existing usecase dbs and the three service dbs.
- New storage methods on `DocumentStorage`: `read(key, maxBytes): Promise<Buffer>` and `readStream(key): Promise<Readable>`, implemented in `S3DocumentStorage`, spec'd like `readRange`.
- New providers: `MediaScanner` (factory by env, like `notifications.module.ts`), `ImageSanitizer`, `MediaScanGate`, in a new `src/media/` module exported to proofs, race-results and races.
- Branded types: scan status and verdict are const objects or string unions (not brands); no new id brands needed. Keys keep their existing brands.
- Dependencies: `sharp` exact-pinned. No clamd client library (protocol is about 60 lines over `node:net`, avoids an unmaintained dependency).

## 6. Testing

- Sniffers: per-flow allowlists, polyglot headers, truncated files, PDF rejected for photos.
- `SharpImageSanitizer`: real libvips on generated fixtures: EXIF (including GPS) absent after sanitise, orientation baked, oversize downscaled, undersize rejected, non-decodable with JPEG header rejected, pixel bomb rejected, animated webp single frame.
- `ClamdMediaScanner`: against a fake TCP server: OK, FOUND, ERROR, size-limit reply, connection refused, idle timeout, chunk framing.
- `MediaScanGate`: full table in 3.4 including both fail modes. Fail closed is the asserted default.
- Each usecase: infected is never stored, scanner down fail-closed stores nothing and returns 503, fail-open stores with `BYPASSED`, status passed to the db.
- Serve gate per site: `PENDING` and `INFECTED` never mint a URL; `CLEAN` and `BYPASSED` do.
- Approve gates at the db level (`where` includes servable status), plus integration specs where the module already has `*.db.int.spec.ts`.
- Env validation: `clamd` without `CLAMD_HOST` fails.

## 7. Rollout

All defaults preserve current behaviour (scanner `none`, existing rows `BYPASSED`). Sanitising is on unconditionally once slices 1 and 2 ship (no flag): it is deterministic and local. Enable scanning per the runbook `docs/runbooks/media-scanning.md`: deploy clamd, set `StreamMaxLength` at least 160M, set env, smoke with the EICAR string, watch logs.

## 8. Open decisions (recommendation first)

- D1 Sync scan in the request (recommended) versus async worker with `PENDING` rows and a sweeper. Async avoids request latency on 150 MiB videos and scanner outages blocking athletes, but adds a job, a polling UX and a window where rows exist unscanned. Revisit if video scan p95 is over about 20 s.
- D2 Fail mode default `closed` when enabled (recommended, per ticket). Fail-open is an ops escape hatch for a scanner outage during a race-day upload rush; every open pass is logged at error.
- D3 Infected objects: delete (recommended; nobody needs the malware, and keeping it adds risk) versus retain under a `quarantine/` prefix with a lifecycle rule for forensics.
- D4 Video: no re-encode, no dimension or duration limit (recommended, ffmpeg is a large dependency and CPU cost). Accept that GPS metadata remains in videos.
- D5 PDF verification documents: allow and scan only (recommended, athletes upload entry confirmations as PDFs) versus restrict to images so everything is sanitisable.
- D6 HEIC/HEIF photos (iPhone) stay unsupported as today; adding needs libheif in the sharp build. Follow-up if athletes hit it.
- D7 Min side 200 px and max output side 4,096 px are judgement calls; confirm with staff that 4,096 px keeps bib numbers legible.
- D8 Existing rows backfilled `BYPASSED`, not re-scanned in this ticket. A rescan job is a follow-up.
- D9 clamd `StreamMaxLength` must cover 150 MiB; otherwise legitimate videos fail closed. Documented, and surfaced as `media_scan_unavailable` with an error log naming the size limit.

## 9. Follow-up tickets (not in this work)

1. Moderation flag and report-abuse path (explicitly out of scope by the user).
2. HTTP provider scanner adapter behind `MediaScanner`.
3. Rescan job for `BYPASSED` rows and after signature updates (the only writer of `INFECTED`/`PENDING`).
4. Orphan sweep for unreferenced upload-key objects and S3 lifecycle.
5. Video metadata strip, dimension and duration limits (ffprobe).
6. HEIC support.
7. Staff console scan badge and athlete-facing copy for the new error codes (web).
8. Strike or trust signal on repeated `media_infected` uploads.

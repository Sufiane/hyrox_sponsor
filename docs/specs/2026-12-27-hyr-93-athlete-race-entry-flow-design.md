# HYR-93: athlete race entry, bib upload and zone floor-price flow

Date: 2026-12-27
Branch: hyr-93
Ticket: HYR-93 "feat(web): athlete race entry, bib upload and zone floor-price pages"

## Goal

An athlete can, from `/account/entries`, log a race entry (race, date, division), upload a bib or
confirmation document and see its review status, then set per-zone floor prices ($10 platform
minimum) through the body map. Mobile usable at 390px, with empty, loading and error states.

Out of scope: auctions and bids (HYR-92 / HYR-106), staff review UI, result submission changes,
any new per-entry floor-price endpoint.

## Verified current state

Backend:
- `POST /athletes/:athleteId/race-entries` (`src/races/race-entry.controller.ts`) takes
  `{name, location, date, timezone, division}`. `date` is ISO 8601 with offset, between 2017-01-01 and
  now + 2 years. `timezone` is an IANA name. The race is created or reused implicitly by name key.
  Returns the entry with its race. 409 `race_entry_date_conflict` on a date conflict.
- That controller has no `JwtAuthGuard` and never checks `:athleteId` against the caller. Anyone can
  log an entry for any athlete. This is an auth hole and is fixed in this ticket (backend slice).
- `POST /race-entries/:raceEntryId/verification-document` is guarded. Multipart field `document`, body
  `bibNumber` (1 to 20 chars after trim), max 10 MiB (`MAX_DOCUMENT_BYTES`). Allowed types are
  detected by magic bytes in `src/common/document-sniffer.ts`: JPEG, PNG, WebP, PDF. Domain errors:
  `race_entry_not_found` (404, also for another athlete's entry), `athlete_banned` (403),
  `race_entry_already_verified` (409), `race_already_started` (409), `document_missing`,
  `document_too_large`, and an unsupported-type code (confirm exact code name while implementing the
  client error map).
- `GET /race-entries/:raceEntryId/verification` returns
  `{verificationStatus: PENDING|VERIFIED|REJECTED, bibNumber, hasDocument, rejectionReason, submittedAt, reviewedAt}`.
  A new entry starts PENDING with `hasDocument: false`, so "needs document" is derived on the client
  from `hasDocument === false`.
- `GET /race-entries` lists own entries:
  `{items: [{raceEntryId, raceName, raceDate, timezone, division, bibVerificationStatus, resultStatus}]}`.
- `GET /public/races` is a cursor-paginated catalogue of races that already have public entries.
- `GET /zone-floor-prices` and `PUT /zone-floor-prices/:zone` are athlete-level, not per entry.

Web:
- `web/src/lib/results` already has `authedResultSubmitApi().listOwnEntries()`, `EntryList.svelte`,
  `division-label.ts`, `format-race-date.ts`, `DIVISION_CODES`, `PublicRaceListItem`, and
  `createResultsApi().listRaces(cursor)`.
- `/account/entries` renders `EntryList`; its empty state says logging from the website is not
  available. Must change.
- `/account/floor-prices` uses `BodyZoneSpotlight` and `ZoneFloorPricePanel` with
  `PLATFORM_MINIMUM_FLOOR_PRICE_CENTS`.
- `web/src/lib/proofs/direct-upload.ts` uses XHR for progress against a presigned ticket. It is not
  reusable as is (auth header, multipart field name) but is the pattern.
- `createAuthedFetch` refreshes tokens and retries once on 401 but exposes no upload progress.
- Design tokens: `web/src/lib/ui/ui-classes.ts` and `app.css` (pitch / volt).
- Nav already links "My entries"; no nav change needed.

## Design

### Routes

| Route | Purpose |
|---|---|
| `/account/entries` (existing) | List, "Add race" CTA, per-entry next action |
| `/account/entries/new` | Log a race entry |
| `/account/entries/[raceEntryId]` | Entry detail: stepper, bib upload, verification status |
| `/account/floor-prices` (existing) | Accepts optional `?entry=<raceEntryId>` for context |

`/account/entries/new` and `[raceEntryId]` sit under the existing `/account/entries` nav prefix, so the
"My entries" nav item stays active. Breadcrumbs follow the existing shell pattern.

### Step model (stepper / checklist)

Three steps, derived purely from the entry and verification status (pure function, unit tested):

1. Race logged: always complete once the entry exists.
2. Bib document: states `needed` (hasDocument false), `in_review` (PENDING with document),
   `verified`, `rejected` (show `rejectionReason`, allow re-upload).
3. Floor prices: link step, not backend-tracked. Always available. Shown as "Set your floor prices"
   linking to `/account/floor-prices?entry=<id>`. It is never marked complete in this ticket because
   there is no per-entry state (see open questions).

Entry status label: "Unverified" while step 2 is not `verified`, "Verified" once it is. Reuses the
existing `BADGE_*` classes.

Per-entry next action on the list (pure function `entryNextAction(entry, verification?)`):
- bibVerificationStatus REJECTED: "Upload a new document" to detail.
- PENDING: "Upload bib document" or "Awaiting review". The list payload has no `hasDocument`, so a
  PENDING entry always links to the detail page with the label "Open entry" and the badge
  "Awaiting review / Bib needed" is only exact on the detail page. Keep the list badge as today
  ("Bib: Awaiting review") and make the row action "Manage entry". (Open question: add `hasDocument`
  to the list payload later.)
- VERIFIED: existing "Add result" / "Edit result" action stays, plus a "Floor prices" link.

### Log entry form (`/account/entries/new`)

- Catalogue picker: loads `/public/races` (first page, "Load more" using `nextCursor`), shown as a
  searchable-by-eye list of radio cards on mobile (not a bare `<select>`; races carry name, date and
  location). Choosing one prefills name, location, date and timezone, which are shown read-only with an
  "Edit details" escape that reveals the manual fields.
- "My race isn't listed" reveals manual fields: name, location, date (date + time), timezone
  (default from `Intl.DateTimeFormat().resolvedOptions().timeZone`, user can change from a short list
  plus free text validated against `Intl`).
- Division: `<select>` of `DIVISION_CODES` with `divisionLabel`.
- Date to ISO with offset: pure helper `toRaceInstant(localDate, localTime, timezone)` producing an
  ISO string with offset for the chosen IANA zone. Catalogue races already carry an ISO instant, so
  they pass through untouched.
- Submit: `POST /athletes/{session.athlete.id}/race-entries`. On success `goto` the entry detail page.
- Errors (snake_case code to plain copy map): `race_entry_date_conflict` ("You already have an entry
  for this race on that date."), `athlete_banned`, validation 400, network failure, 401/403.
- Double-submit protection (disable button, `aria-busy`).

### Entry detail and bib upload (`/account/entries/[raceEntryId]`)

- Loads the entry (from `listOwnEntries`, find by id; there is no get-one endpoint) and
  `GET /race-entries/:id/verification`. Not found in list: "We could not find that race entry" state.
- Stepper at top (an `<ol>` with `aria-current="step"` on the next action).
- Upload form: file input (`accept="image/jpeg,image/png,image/webp,application/pdf"`, with
  `capture` hint not forced), bib number input (maxlength 20, required).
- Client checks before sending: type (by `file.type`, server re-sniffs bytes), size <= 10 MiB,
  bib non-empty. Errors inline, linked via `aria-describedby`.
- Preview: image types via `URL.createObjectURL` (revoked on destroy/replace); PDF shows file name,
  size and a generic document icon.
- Progress: XHR helper `uploadVerificationDocument(url, formData, getToken, onProgress)`. Token from
  `session` (refresh first when expiring); one retry on 401 after refresh. Progress rendered as
  `<progress>` with `aria-live="polite"` text.
- After success: re-fetch verification, show status card.
- Status card: PENDING + hasDocument "Submitted, awaiting review" with submittedAt; VERIFIED
  "Verified" with reviewedAt, upload form hidden; REJECTED shows `rejectionReason` and the form with
  "Upload a new document". `race_entry_already_verified` and `race_already_started` map to plain copy
  and hide the form.
- Never display the stored document (no read endpoint exists); only the local preview.

### Floor prices (per-entry wiring, contextual only)

Floor prices are athlete-level. `/account/floor-prices?entry=<id>` shows a small context banner
("Setting prices for your account. They apply to all your races.") with the entry name, plus a "Back
to entry" link. Invalid or missing entry id is ignored silently (banner hidden). No API change. This
is deliberately honest about scope instead of implying per-entry prices.

### Backend security fix

`RaceEntryController` gets `@UseGuards(JwtAuthGuard)` and `@CurrentAthleteId()`. If the current
athlete id is missing: 401 `invalid_token`; if it differs from `params.athleteId`: 403
`athlete_mismatch` (use the existing `ForbiddenError` domain error and log the readable message with
both ids at the throw site). The comparison lives in `RaceEntryService.logRace`: the ownership
check lives in the service so it stays unit testable and the controller passes both ids. Hexagonal split unchanged (no db changes). Update
`race-entry.controller.spec.ts` and `race-entry.service.spec.ts`; check integration specs that call
the endpoint unauthenticated and update them.

### Mobile and a11y

- Single column below `md`, tap targets min 44px (`min-h-11`), 390px verified by screenshots.
- Every input has a visible label; errors use `role="alert"`; loading uses `role="status"`.
- Stepper is an ordered list with text status, not color only.
- Focus moves to the status card heading after upload and to the first invalid field on submit failure.
- Plain copy; no jargon ("bib" explained once: "the number on your race bib or your entry confirmation").

### Test strategy

- Backend: vitest unit specs (controller, service). Nested `describe('when ...')`.
- Web: vitest spec per pure helper and per component, nested `describe('when ...')`, `it` states the
  outcome only. Page specs follow `entries-page.spec.ts` patterns.
- Manual/visual: extend the mock API (`.context/tmp/mock-api/server.mjs`, gitignored) with stateful
  in-memory `POST /athletes/:id/race-entries`, `POST /race-entries/:id/verification-document`,
  `GET /race-entries/:id/verification` (flipping to VERIFIED/REJECTED via a dev query),
  and Playwright screenshots at 1280 and 390 widths into `.context/screenshots/listing/`, embedded in
  the PR description.

## Ticket split

See the plan for sizes. Four independently mergeable PRs, each one layer and one actor (athlete):

1. Backend: auth guard and ownership check on log race (~120 lines).
2. Web: log entry form, catalogue picker, `/account/entries` CTA and empty state (~500 lines).
3. Web: entry detail, stepper, bib upload and verification status (~560 lines). After 2.
4. Web: floor-prices entry context, list next-actions, screenshots and docs (~230 lines). After 3.

## Open product questions

1. Per-entry floor prices: does product want entry-scoped prices (new backend model and endpoints) or
   is athlete-level plus context link correct? This spec assumes athlete-level.
2. Should step 3 ever be "complete"? Needs a signal, e.g. at least one saved zone price.
   Assumption: never marked complete; treat "has any floor price" as a possible follow-up using
   `GET /zone-floor-prices`.
3. Add `hasDocument` to `GET /race-entries` so the list can say "Bib needed" vs "Awaiting review"?
   Follow-up ticket proposed.
4. Catalogue only contains races with public entries, so a brand-new race always goes through the
   manual path. Is a staff-curated catalogue wanted?
5. Duplicate-name races: manual entries are matched by normalized name key. Do we warn when the typed
   name is near a catalogue race?
6. A bib upload is blocked after race start (`race_already_started`). Is there a recovery path for late
   uploads, or is the copy "contact support" enough?
7. Can an athlete delete or edit a logged entry (wrong division)? No endpoint exists; out of scope,
   follow-up.
8. Is the 403 `athlete_mismatch` fix acceptable as part of this ticket, or should it ship as a
   separate security ticket first? Plan treats it as PR 1 so it can be merged immediately.

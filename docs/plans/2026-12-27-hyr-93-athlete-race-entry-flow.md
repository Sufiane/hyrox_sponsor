# HYR-93 athlete race entry flow implementation plan

Spec: `docs/specs/2026-12-27-hyr-93-athlete-race-entry-flow-design.md`

Conventions for every task: conventional commits (`feat(web): ...`, `fix(races): ...`), explicit
return types, no single-letter names, no barrel files, exact-pinned deps (no new deps expected),
comments only for non-obvious why, snake_case error codes, nested `describe('when ...')` in specs,
`it` titles state the outcome only. Stage and stop before committing; user reviews with `/crit`.
Do not touch auctions or bids areas (HYR-92 / HYR-106).

## Proposed ticket split (top-level)

Total estimate: about 1,400 lines including tests and docs, over the 800 cap, so split in four PRs.

| PR | Layer / actor | Scope | Est. lines | Depends on |
|---|---|---|---|---|
| 1 | backend / athlete | Guard + ownership check on log race | ~120 | none |
| 2 | web / athlete | Log entry form, catalogue picker, entries CTA + empty state | ~500 | none (merge after 1 for safety) |
| 3 | web / athlete | Entry detail, stepper, bib upload, verification status | ~560 | 2 |
| 4 | web / athlete | Floor-prices entry context, list next actions, screenshots | ~230 | 3 |

Backend PR 1 and web PR 2 are independent and can be dispatched in parallel
(`backend-builder` and `frontend-builder`). PRs 3 and 4 are sequential after 2. Follow-up tickets
(not in this plan): `hasDocument` on `GET /race-entries`, edit/delete entry, floor-price completion
signal, per-entry floor prices (pending product answer).

Branch note: this branch is `hyr-93`. Each PR slice should be cut from it in order or from main per
slice; coordinator decides. Rename rules from the user's CLAUDE.md apply before pushing.

---

## PR 1: backend, authenticate log race (~120 lines)

### Task 1.1 Failing tests (service)
Files: `src/races/race-entry.service.spec.ts`
- Add `describe('logRace')` cases:
  - `when the caller is a different athlete` -> rejects with `ForbiddenError('athlete_mismatch')`, usecase not called.
  - `when the caller is the same athlete` -> delegates to usecase.
- Run `npx vitest run src/races/race-entry.service.spec.ts`, expect fail.

### Task 1.2 Service change
Files: `src/races/race-entry.service.ts`
- Change signature to `logRace(currentAthleteId: AthleteId, athleteId: AthleteId, input: LogRaceInput)`.
  Two same-typed params: both branded `AthleteId`, accepted per the branded-types rule, but name them
  clearly. Alternative: single input object `{ currentAthleteId, targetAthleteId, input }`; prefer the
  object to prevent swapped args.
- When ids differ: `this.logger.warn(\`Athlete ${currentAthleteId} tried to log a race for ${targetAthleteId}\`)`
  then `throw new ForbiddenError('athlete_mismatch')`. No ORM import.
- Check `ForbiddenError` mapping to 403 in the existing domain-error filter.

### Task 1.3 Controller tests then change
Files: `src/races/race-entry.controller.spec.ts`, `src/races/race-entry.controller.ts`
- Tests: `when the token carries no athlete id` -> `UnauthorizedException('invalid_token')`;
  `when authenticated` -> passes both ids and mapped body to service; DTO not passed through (keep).
- Controller: `@UseGuards(JwtAuthGuard)`, `@CurrentAthleteId() currentAthleteId: AthleteId | undefined`,
  reuse the same `requireAthleteId` approach as `race-entry-verification.controller.ts` (private
  method; do not extract a shared helper unless a third use appears).

### Task 1.4 Integration and e2e fallout
- `grep -rn "race-entries" src --include=*.spec.ts` and any `*.int.spec.ts` / e2e calling log race
  without a token; update to send a valid token and matching id. Add one test for 403 mismatch if an
  HTTP-level spec already exists for this controller; otherwise skip.
- Check the `races.module.ts` imports auth module so the guard resolves (verification controller
  already uses it in the same module, so likely no change).

### Task 1.5 Verify and stage
- `npm run lint`, `npx tsc -p tsconfig.typecheck.json`, `npx vitest run src/races`.
- Stage only; message: `fix(races): require auth and ownership when logging a race entry`.

---

## PR 2: web, log entry (~500 lines)

All paths under `web/src/`.

### Task 2.1 Pure helpers (TDD)
Files (each with `.spec.ts`):
- `lib/entries/race-instant.ts`: `toRaceInstant({date, time, timezone}): string | null` returning ISO
  with offset for the IANA zone (use `Intl.DateTimeFormat` with `timeZoneName: 'longOffset'`); returns
  null for impossible dates. Specs: `when the zone observes DST`, `when the date is invalid`.
- `lib/entries/timezone-options.ts`: `isValidTimezone(name)`, `defaultTimezone()`, short common list.
- `lib/entries/log-entry-validation.ts`: `validateLogEntry(form): FieldErrors` (name 1-120, location
  1-120, date in [2017-01-01, now + 2y], division in `DIVISION_CODES`, timezone valid). Mirrors the
  server DTO limits. Specs per rule with `when ...` describes.
- `lib/entries/entry-errors.ts`: `entryErrorMessage(code, status?)` map: `race_entry_date_conflict`,
  `athlete_banned`, `validation_failed`, `athlete_mismatch`, `request_failed`, default. Follow the
  style of `lib/results/result-errors.ts`.

### Task 2.2 API client (TDD)
Files: `lib/entries/entry-api.ts`, `entry-api.spec.ts`, `authed-entry-api.ts`
- `createEntryApi(baseUrl, authedFetch)` with `logRace(athleteId, input): Promise<ApiResult<LoggedEntry>>`
  using `sendJson` from `lib/results/api-result.ts`. Types in `lib/entries/entry-types.ts`
  (`LogEntryInput`, `LoggedEntry` with `id`). Spec: `when the server returns 409`, `when it returns 201`.
- Confirm the actual response shape (`RaceEntryWithRace` in
  `src/races/usecases/log-race/log-race.usecase.db.ts`) and type only the fields used (`id`).

### Task 2.3 Catalogue picker component
Files: `lib/entries/CataloguePicker.svelte`, `.spec.ts`
- Props: `races`, `selectedId`, `onselect`, `hasMore`, `onloadmore`, `loading`, `error`, `onretry`.
- Radio-card list (`fieldset` + `legend`), min-h-11 cards, "Load more" button, empty state ("No races
  to pick from yet. Add yours below."), error state with retry.
- Specs: `when the list is empty`, `when a race is selected`, `when more pages exist`, `when loading failed`.

### Task 2.4 Log entry form
Files: `lib/entries/LogEntryForm.svelte`, `.spec.ts`
- Composes `CataloguePicker`, manual toggle "My race isn't listed", division select, submit.
- Catalogue selection prefills and locks manual fields (read-only summary + "Edit details").
- Submit disabled while pending (`aria-busy`), field errors `aria-describedby`, server error `role="alert"`,
  focus first invalid field.
- Specs: `when a catalogue race is chosen`, `when entering a race manually`, `when fields are invalid`,
  `when the server reports a date conflict`, `when submit succeeds` (calls `onlogged(id)`).

### Task 2.5 Route `/account/entries/new`
Files: `routes/account/entries/new/+page.svelte`, `new-entry-page.spec.ts`
- `AuthGate`, `PageHeader` (eyebrow "Your account", title "Add a race", breadcrumb back to entries),
  loads first catalogue page via `createResultsApi().listRaces()` (use the public API factory pattern
  already in `lib/results/results-loaders.ts`; confirm the client-side fetch path, since the public
  loader is server-side; if client-side access is awkward, call `/public/races` with plain fetch via
  `createResultsApi({baseUrl, fetchImpl: fetch})`).
- On success `goto('/account/entries/' + id)` (page will 404 until PR 3 merges; in PR 2 redirect to
  `/account/entries` with a success banner via `?added=1` and remove in PR 3. Decision: PR 2 redirects
  to `/account/entries`; PR 3 switches to the detail page.)
- Spec: `when unauthenticated` (AuthGate), `when the catalogue fails to load` (manual form still usable).

### Task 2.6 Entries list CTA and empty state
Files: `routes/account/entries/+page.svelte`, `lib/results/EntryList.svelte`, `EntryList.spec.ts`, `entries-page.spec.ts`
- Add "Add race" primary button link in the page header slot (always visible, 44px).
- Replace empty state copy: "You have no race entries yet. Add the race you are entering and we will
  guide you through the bib check." with the same CTA.
- Update existing specs that assert the old copy.

### Task 2.7 Verify and stage
- `cd web && npm run check && npx vitest run && npm run lint`.
- Mobile 390px screenshots handled in PR 4 (mock API extension happens there; if PR 2 needs them
  earlier, extend mock with `POST /athletes/:id/race-entries` only).
- Message: `feat(web): add athlete race entry form with race catalogue`.

---

## PR 3: web, entry detail, stepper, bib upload (~560 lines)

### Task 3.1 Pure helpers (TDD)
Files in `lib/entries/` each with spec:
- `entry-steps.ts`: `buildSteps(entry, verification): Step[]` and `entryStatusLabel(verification)`.
  Describes: `when no document is uploaded`, `when review is pending`, `when verified`, `when rejected`.
- `document-check.ts`: `checkDocument(file): string | null` (type in jpeg/png/webp/pdf, size <= 10 MiB,
  non-empty) returning error codes; reuse limit constant mirrored from the backend
  (`MAX_DOCUMENT_BYTES` = 10_485_760).
- `bib-check.ts`: `checkBib(value)` trim, 1-20 chars.
- Extend `entry-errors.ts` with verification codes: `document_missing`, `document_too_large`,
  unsupported type code (confirm in `detectDocumentType` caller), `race_entry_already_verified`,
  `race_already_started`, `race_entry_not_found`, `athlete_banned`.

### Task 3.2 Verification API and upload helper (TDD)
Files: `lib/entries/verification-api.ts`, `.spec.ts`, `upload-document.ts`, `.spec.ts`
- `getVerification(raceEntryId)` -> `ApiResult<VerificationView>` (types in `entry-types.ts`).
- `uploadDocument({url, file, bibNumber, getToken, refresh, onProgress})`: XHR multipart (`document`,
  `bibNumber`), `Authorization` header, progress callback, one retry on 401 after `refresh`, resolves
  to parsed JSON or `{code, status}` failure. Spec with a fake XHR: `when progress events fire`,
  `when the server returns 401 once`, `when the network fails`, `when the server returns 400 with a code`.
- Alternative if XHR proves heavy: use `authedFetch` and an indeterminate progress bar. Decide in
  the task; XHR preferred for the AC "progress".

### Task 3.3 Components
Files in `lib/entries/` each with spec:
- `EntryStepper.svelte`: ordered list, text statuses, `aria-current="step"`, links.
- `DocumentUploadForm.svelte`: file input, bib input, local preview (image via object URL, PDF as name
  and size), progress, errors, "Replace file", disabled while uploading, revokes object URL.
- `VerificationStatusCard.svelte`: PENDING/VERIFIED/REJECTED with dates (`formatRaceDate`-style
  formatter for instants), rejection reason, role/heading focus target.
- Specs follow `when ...` per state; check no color-only status.

### Task 3.4 Route `/account/entries/[raceEntryId]`
Files: `routes/account/entries/[raceEntryId]/+page.svelte`, `entry-detail-page.spec.ts`
- Loads entry from `listOwnEntries` (find by id) and verification; states: loading, not found,
  load error with retry, ready.
- Composes header (race name, date, division, status badge), stepper, status card, upload form
  (hidden when VERIFIED or on `race_already_started`), link to floor prices
  (`/account/floor-prices?entry=<id>`), link to result submit when verified.
- After upload success re-fetch verification and move focus to the status card.
- Switch `/account/entries/new` success redirect to the detail page (Task 2.5 follow-through) and
  update its spec.

### Task 3.5 Verify and stage
- `cd web && npm run check && npx vitest run && npm run lint`.
- Message: `feat(web): add bib document upload and verification status for race entries`.

---

## PR 4: web, floor-price context, list actions, screenshots (~230 lines)

### Task 4.1 Floor-price entry context (TDD)
Files: `lib/entries/entry-context.ts` (+spec), `lib/entries/EntryContextBanner.svelte` (+spec),
`routes/account/floor-prices/+page.svelte`, `floor-prices-page.spec.ts`
- Read `page.url.searchParams.get('entry')`; look up the entry in `listOwnEntries`; when found, show
  banner "These prices apply to all your races, not just <race name>." and "Back to entry" link; when
  not found or the request fails, show nothing (no error).
- Specs: `when no entry param`, `when the entry exists`, `when the entry id is unknown`, `when listing fails`.

### Task 4.2 List next actions
Files: `lib/results/EntryList.svelte`, `EntryList.spec.ts`, `lib/entries/entry-next-action.ts` (+spec)
- Pure `entryNextAction(entry)` -> `{label, href}`; per row show "Manage entry" (detail), plus
  existing result action when verified, plus "Floor prices" link.
- Specs: `when the bib is rejected`, `when the bib is pending`, `when the bib is verified`.

### Task 4.3 Mock API and screenshots
Files (gitignored `.context`, not committed): `.context/tmp/mock-api/server.mjs`,
`.context/screenshots/listing/*.png`
- Extend mock: stateful entries, `POST /athletes/:id/race-entries` (409 for same race+date),
  `POST /race-entries/:id/verification-document` (multipart parse, 400 for >10 MiB or wrong type),
  `GET /race-entries/:id/verification` (query/dev hook to flip to VERIFIED/REJECTED), `GET /public/races`.
- Playwright: screenshots at 1280 and 390 widths of entries (empty and populated), new entry form
  (catalogue and manual, with error), detail (needs document, uploading, pending, rejected, verified),
  floor prices with context banner. Embed in the PR description (copy images into the repo
  `docs/screenshots/hyr-93/` only if the repo convention does so, as earlier commits
  `docs(web): add navigation screenshots` suggest; follow that convention).
- Files under `docs/` if committed: separate `docs(web): add race entry screenshots` commit.

### Task 4.4 Verify and stage
- `cd web && npm run check && npx vitest run && npm run lint`; manual 390px pass with the mock API.
- Message: `feat(web): connect floor prices to race entry flow`.

---

## Risks and notes

- The `athlete_mismatch` change alters a public endpoint contract (now requires a token). Only the
  web client calls it; no mobile client exists per repo layout, confirm before merge.
- `Intl` offset formatting (`longOffset`) needs Node 24 / modern browsers; fine for the target.
- Object URLs must be revoked to avoid leaks; covered by a spec.
- The list payload lacks `hasDocument`; row action is "Manage entry" until a follow-up ticket.

## Open product questions

1. Per-entry floor prices vs athlete-level with context link (plan assumes the latter).
2. Should the floor-price step ever show as complete (needs "has any price" signal)?
3. Add `hasDocument` to `GET /race-entries`?
4. Staff-curated race catalogue, since the public catalogue only lists races with public entries.
5. Near-duplicate race name warning on manual entry.
6. Recovery path for late uploads after `race_already_started`.
7. Edit or delete a logged entry (wrong division or date).
8. Ship the auth fix as its own security ticket first, or inside HYR-93 (plan: PR 1, mergeable alone).

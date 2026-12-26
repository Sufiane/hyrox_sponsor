# HYR-90 Trust Band Filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /public/athletes?trustBand=low|building|good|excellent` filters by trust band; `/athletes` gets a trust chip row.

**Architecture:** Band to score range is exported from the trust policy. The filter is a SQL predicate on the exported `trustScoreSql` inside the raw `ranked` subquery, so keyset paging sees an already filtered set. `name`/`sponsored` sorts join the raw path only when a band is set. Web mirrors the gender chips.

**Tech Stack:** NestJS, Prisma 6 raw SQL, Vitest, class-validator, SvelteKit + Svelte 5. No new dependencies, so no version pins.

**Spec:** `docs/specs/2026-12-26-hyr-90-trust-band-filter-design.md` (decisions D1-D12). If D6/D7 (routing and where the filter lives) change, stop and re-plan B1.

## Proposed ticket split (each slice independently mergeable, one layer and one actor (public) each)

Total about 720 lines with tests and docs. Sum is under the ~800 cap but it spans contract, backend and web, so split.

| Slice | Tasks | Layer | Est. lines | Depends on |
|---|---|---|---|---|
| C1 | Tasks 1-2: spec/plan docs, shared band list, policy ranges | docs + contract | ~200 (docs ~130) | none |
| B1 | Tasks 3-7: where, DTO, service, db, int spec | backend | ~400 | C1 |
| W1 | Tasks 8-11: api, url, chips, search box | web | ~250 | C1 |

Parallelism: C1 first. B1 and W1 are fully independent after C1 (web tests use fake fetch and the pinned contract in spec section 4), so dispatch `backend-builder` and `frontend-builder` in parallel. Deploy backend before web. If B1 passes ~700 lines, cut after Task 5 (service) and move Tasks 6-7 to B2.

## Global constraints (CLAUDE.md)
- Explicit return types everywhere; no single-letter vars (loop `i` only); braces on every `if`, blank line before `if/for/return/throw`; no `!!`; no barrel files; numeric separators for 5+ digit literals; `readonly` constructor properties; no comments unless a non-obvious why.
- Error codes are snake_case; human detail goes to `logger.warn`.
- Service never imports Prisma; only `athlete-search.db.ts` does.
- Tests: nest `describe('when ...')`, short `it` titles, shared setup in that describe's `beforeEach`.
- Conventional commits (`feat(athletes): ...`), body footer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage, do not commit, until the user reviews (`/crit`).
- Verify with `npm run verify:fast` and `npm run test:integration` (B1) before staging.

---

## Slice C1 (docs and contract)

### Task 1: Policy band ranges (backend layer file, ships in C1)
Files: `src/trust/trust-score-policy.ts`, `src/trust/trust-score-policy.spec.ts`.

- [ ] Failing spec (in a new `describe('TRUST_BAND_RANGES')`):
  - `when every score from 0 to 100 is checked` -> `it('places it inside the range of its band', ...)` loops `for (let i = MIN_SCORE; i <= MAX_SCORE; i += 1)` and asserts `i >= range.min && i <= range.max` for `TRUST_BAND_RANGES[bandFor(trustScore(i))]`.
  - `when the ranges are sorted by min` -> `it('tiles 0 to 100 without gap or overlap', ...)`: first min is `MIN_SCORE`, last max is `MAX_SCORE`, each next min equals previous max + 1.
  - literal check: `low 0-24`, `building 25-59`, `good 60-84`, `excellent 85-100`.
- [ ] Run, see fail.
- [ ] Implement, next to `bandFor`:
```ts
export const TRUST_BAND_RANGES: Record<TrustBand, { min: number; max: number }> = {
  low: { min: MIN_SCORE, max: BUILDING_FROM - 1 },
  building: { min: BUILDING_FROM, max: GOOD_FROM - 1 },
  good: { min: GOOD_FROM, max: EXCELLENT_FROM - 1 },
  excellent: { min: EXCELLENT_FROM, max: MAX_SCORE },
};
```
- [ ] Run spec, pass. (~35 lines)

### Task 2: Shared contract
Files: `shared/src/athlete-search.ts`, `shared/src/athlete-search.spec.ts`.

- [ ] Failing spec: `ATHLETE_SEARCH_TRUST_BANDS` equals `['low','building','good','excellent']`.
- [ ] Add `export const ATHLETE_SEARCH_TRUST_BANDS = ['low', 'building', 'good', 'excellent'] as const;` and change `AthleteSearchBand` to `(typeof ATHLETE_SEARCH_TRUST_BANDS)[number]`. Type is unchanged for consumers.
- [ ] Backend contract assertion (put in Task 6's contract spec, listed there): shared list equals `Object.keys(TRUST_BAND_RANGES)`.
- [ ] Run shared tests, typecheck. (~25 lines)
- [ ] Docs: this spec and plan are the doc deliverable; also update spec `2026-12-25-public-athlete-search-design.md` follow-up F2 to "done in HYR-90, see its spec" (3 lines) and, if the API section of that spec lists query params, add `trustBand`.

---

## Slice B1 (backend, after C1)

### Task 3: Filters type
Files: `src/public-athletes/search/athlete-search-where.ts` and its spec, `athlete-search.db.spec.ts` fixture.

- [ ] Add `trustBand: AthleteSearchBand | null` to `SearchFilters` (import type from shared). Update every `SearchFilters` fixture in specs (`athlete-search-where.spec.ts`, `athlete-search.db.spec.ts`, `athlete-search.db.int.spec.ts` `filters()` helper, service spec expectations) with `trustBand: null`.
- [ ] Spec in where spec: `when trustBand is set` -> `it('leaves the prisma where unchanged', ...)` (athleteSearchWhere ignores it; the db routes to raw instead). Run: typecheck drives the fixture edits. (~25 lines)

### Task 4: DTO and service parsing
Files: `dto/athlete-search-query.dto.ts` (+spec), `athlete-search.service.ts` (+spec).

- [ ] DTO failing specs: `when trustBand is a string` accepted as is; `when trustBand is longer than 20 chars` rejected with `validation_failed`.
- [ ] DTO: add
```ts
@IsOptional()
@IsString()
@MaxLength(SORT_PARAM_MAX_LENGTH)
trustBand?: string;
```
- [ ] Service failing specs (mirror the `sort_invalid` specs): `when trustBand is omitted` passes `trustBand: null` to `db.searchAthletes`; `when trustBand is a valid band` passes it through (it.each over 4 bands); `when trustBand is unknown` throws `InvalidValueError('trust_band_invalid')`, calls `Logger.warn`, never calls the db.
- [ ] Service: add
```ts
private parseTrustBand(raw: string | undefined): AthleteSearchBand | null {
  if (raw === undefined) {
    return null;
  }

  const band = ATHLETE_SEARCH_TRUST_BANDS.find((candidate) => candidate === raw);

  if (band === undefined) {
    this.logger.warn(`Athlete search rejected unknown trustBand "${raw}"`);

    throw new InvalidValueError('trust_band_invalid');
  }

  return band;
}
```
  and call it first thing in `search` (before the db call; validate before cursor work), setting `trustBand` in `filters`.
- [ ] Run specs. (~110 lines)

### Task 5: Controller contract spec
Files: `athlete-search.contract.spec.ts`.

- [ ] Add: `when trustBand is invalid` -> 400 with `trust_band_invalid`; `when trustBand is valid` -> 200 and the service receives it; assert `ATHLETE_SEARCH_TRUST_BANDS` equals `Object.keys(TRUST_BAND_RANGES)` (parity of shared list and policy). Run. (~40 lines)

### Task 6: Db routing and SQL
Files: `athlete-search.db.ts`, `athlete-search.db.spec.ts`.

- [ ] Failing unit specs (mock Prisma, inspect `$queryRaw` argument `.sql`/`.values`, as the existing trust-sort specs do):
  - `when trustBand is null and sort is name` -> uses `athlete.findMany` ordered by Prisma, `$queryRaw` not called (guards no-retrofit).
  - `when trustBand is set` -> `it.each(['name','sponsored','soonest','trust','finish'])` calls `$queryRaw` once, with SQL containing `BETWEEN` and values including the band's min and max; `finish` case supplies `raceId`.
  - `when sort is name and a cursor is set` -> keyset SQL compares `ranked.sort_value` with a `text` cast; `when sort is sponsored` -> `int` cast.
  - hydration: ids returned by raw are re-queried with `findMany({ where: { id: { in } } })` and records come back in raw order with `trustScore`/`nextRaceDate`/`finishTimeSeconds` null for name/sponsored.
- [ ] Implement in `athlete-search.db.ts`:
  - `type RawSort = 'name' | 'sponsored' | 'soonest' | 'trust' | 'finish';` and `isRawSort` includes them; extra routing helper `private usesRawPath(query: SearchQuery): boolean { return isRawSort(query.sort) || query.filters.trustBand != null; }`. Careful: the existing `isRawSort` must keep meaning "sort needs raw" for the unfiltered path, so keep two names: `needsRawSort(sort)` (soonest, trust, finish) and `usesRawPath(query)`; `searchAthletes` branches on `usesRawPath`. Let `rawExtras` return `NO_EXTRAS` for `name`/`sponsored`.
  - `rawSortSource`: `name` -> `{ value: Prisma.sql\`a.name\`, join: Prisma.empty }`; `sponsored` -> `a.lifetime_sponsorship_cents` (column mapped in schema, `Int`).
  - `rawKeyset`: choose cast per sort: `name` -> `${after.value}::text`, `sponsored`/`trust` -> `::int`, `soonest` -> existing timestamptz branch. Keep the existing `IS NULL` branches (harmless for non-null columns; do not special-case).
  - `trustPredicate(filters)`: returns `Prisma.empty` when null, else
```ts
const { min, max } = TRUST_BAND_RANGES[filters.trustBand];

return Prisma.sql`AND ${trustScoreSql(Prisma.sql`a`)} BETWEEN ${min}::int AND ${max}::int`;
```
  and append `${this.trustPredicate(filters)}` after `${this.termPredicate(filters)}` in `rawSortSql`'s inner `WHERE`.
- [ ] Run unit specs; `npm run lint:arch` (service must not import Prisma). (~150 lines incl. specs)

### Task 7: Integration spec (real Postgres)
Files: `athlete-search.db.int.spec.ts`.

- [ ] Reuse the trust-sort `seedProfile` helper (move it from inside the `trust sort` describe to the file level or into a shared `describe` scope so both blocks use it; keep the edit minimal).
- [ ] New `describe('trustBand filter')` with a `beforeEach` seeding athletes at exact scores: 20 (`Low Lia`: entries 1 + 2 strikes... pick profiles whose EXPECTED score is 20, 24? use score 25 and 60 and 85 boundaries too). Use existing building blocks: entries x5 points, results x5, sponsorships x5, strikes x-20. Target scores 15, 25 (e.g. 1 strike + 2 entries... compute with the policy in the test via `computeTrustScore` to avoid hand arithmetic mistakes and assert the seeded score first), 55, 60, 80, 85, 100. Add one banned athlete with high entries.
- [ ] Cases:
  - `when the band is low/building/good/excellent` -> `it('returns only athletes in range')` via `it.each`, expects exact names, boundary athletes (24|25, 59|60, 84|85) on the right side; banned athlete never present.
  - `when combined with term / division / hasOpenAuctions` -> still AND.
  - `when trust sort is combined` -> order still by score for the band and `trustScore` filled.
  - `describe('paging')`: for each `sort` in the five (finish needs `raceId`) and each `dir`, walk pages with `take` 2 (take = limit+1 as the service does; reuse the existing paging helper) building the cursor the way existing paging specs do; assert concatenated ids equal the unfiltered full listing (same sort/dir, Prisma path for name/sponsored) restricted to that band, no duplicates, no skips.
  - `when no athlete is in the band` -> empty array.
- [ ] Run `npm run test:integration -- athlete-search.db.int` and the whole `npm run test:integration`. (~220 lines incl. refactor of seed helper; the biggest task, the cut point if the PR grows)

### Task 7b: Backend docs
- [ ] If `docs/` or an OpenAPI/README lists public athlete query params, add `trustBand`. (~10 lines)

---

## Slice W1 (web, after C1; independent of B1)

### Task 8: API client
Files: `web/src/lib/athlete-search/athlete-search-api.ts` (+spec), `test-fixtures.ts`.

- [ ] Failing specs: `when trustBand is set` the request URL contains `trustBand=good`; `when null` it is absent. Existing page-shape specs unchanged.
- [ ] Add `trustBand: AthleteSearchBand | null` to `AthleteSearchParams`; `if (params.trustBand != null) { query.set('trustBand', params.trustBand); }` placed after `raceWithinDays`; replace the local `BANDS` literal with `ATHLETE_SEARCH_TRUST_BANDS` (typed `readonly string[]`). Add `trustBand: null` to fixtures. (~35 lines)

### Task 9: URL state
Files: `athlete-search-url.ts` (+spec), `athlete-search-loader.spec.ts` fixture if it builds params.

- [ ] Failing specs: parse `trustBand=excellent` -> `excellent`; `when value is junk` (`trustBand=elite`) -> null (add to the existing junk test; `DEFAULT_PARAMS` gains `trustBand: null`); `buildSearchHref(params, { trustBand: 'good' })` -> `/athletes?trustBand=good`; changing band resets the cursor; `hasActiveFilters` true when only band set; round trip with gender + sort keeps all.
- [ ] Implement `asTrustBand` (mirror `asGender`), parse, `hasActiveFilters`, `buildSearchHref` (set after `raceWithinDays`, before `sort`). (~70 lines)

### Task 10: Chips
Files: `FilterChips.svelte` (+spec).

- [ ] Failing specs (mirror the gender specs): `when no band is selected` four links "Low trust", "Building trust", "Good standing", "Excellent standing" none with `aria-current`; `when a band is selected` its chip has `aria-current="true"` and its href removes `trustBand`; other chips' hrefs set it; `Clear filters` href nulls `trustBand` and shows when only a band is active.
- [ ] Add a third `<ul>` row (aria label via a leading `<li class="shrink-0 text-sm text-ink-soft">Trust</li>` like "Race within"), iterate `ATHLETE_SEARCH_TRUST_BANDS`, label with `bandLabel` from `../trust/trust-labels.ts`, same SELECTED/UNSELECTED classes, toggle `trustBand: selected ? null : band`. Add `trustBand: null` to the clear-filters patch. (~70 lines)

### Task 11: Search box and loader
Files: `SearchBox.svelte` (+spec), `athlete-search-loader.spec.ts`.

- [ ] Failing specs: `when a band is active` the form has hidden `trustBand` input; absent otherwise; loader maps `?trustBand=good` into the api call (loader already uses `parseSearchParams`, so this is a spec only unless the loader enumerates fields).
- [ ] Add `{#if params.trustBand != null}<input type="hidden" name="trustBand" value={params.trustBand} />{/if}` after the gender input. (~30 lines)

### Task 12: Visual check (manual, builder)
- [ ] Run the page against a seeded DB at 360 px and 1024 px; confirm the new chip row scrolls horizontally on mobile like the others and paging works with a band set. Refresh `docs/qa/athlete-search/*.png` only if a screenshot flow exists for filters (optional, not counted in size).

---

## Self-review notes
- Spec coverage: D1-D2 (param, single) Tasks 4/8-10; D3 Task 1; D4 Task 2/5; D5 Task 4/5; D6-D10 Tasks 6-7; D11 Tasks 8-11; D12 deliberately absent.
- Cursor shape and `athlete-search-cursor.ts` intentionally untouched; paging exactness proved in Task 7.
- Type names consistent: `trustBand`, `ATHLETE_SEARCH_TRUST_BANDS`, `TRUST_BAND_RANGES`, error `trust_band_invalid`.

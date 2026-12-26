# HYR-90: Trust band filter for public athlete search (design)

Status: proposed. Extends `docs/specs/2026-12-25-public-athlete-search-design.md` (follow-up F2). The trust and finish sorts and the `dir` param already shipped (HYR-89); this ticket is only the band filter.

## 1. Goal

`GET /public/athletes` accepts `trustBand=low|building|good|excellent` and returns only athletes whose current trust score falls in that band. `/athletes` shows a row of trust chips that toggle the filter. Paging, every sort and every other filter keep working exactly.

## 2. Existing pieces (verified in the repo)

- `src/trust/trust-score-policy.ts`: bands from private constants `BUILDING_FROM=25`, `GOOD_FROM=60`, `EXCELLENT_FROM=85`; `bandFor(score)`; `MIN_SCORE=0`, `MAX_SCORE=100`. `TrustBand` type lives here.
- `src/public-athletes/search/athlete-search.db.ts`: exported `trustScoreSql(athlete)` (SQL mirror of `computeTrustScore`, parity asserted in `athlete-search.db.int.spec.ts`). `name` and `sponsored` sorts use Prisma `findMany`; `soonest`, `trust`, `finish` use `searchByRawSort` (raw SQL `ranked` subquery, outer keyset `WHERE`, hydrate via Prisma).
- `athlete-search-where.ts`: `SearchFilters`, Prisma where builders (cannot express the score).
- Service parses `sort`/`dir` into snake_case `InvalidValueError` codes (`sort_invalid`, `dir_invalid`); DTO carries them as plain bounded strings. Enum-like filters (`gender`) use DTO `@IsIn` and answer generic `validation_failed`.
- Cursor `{sort, dir, value, id}` carries no filter state; filters are re-sent with every page request.
- Web: `athlete-search-url.ts` (parse/build), `athlete-search-api.ts` (query string), `FilterChips.svelte` (gender chips are the model: link chips, toggle off by re-click), `SearchBox.svelte` (hidden inputs keep filters through the GET form), `web/src/lib/trust/trust-labels.ts` (`bandLabel`).

## 3. Decisions

- D1 Param name `trustBand`. Matches `raceWithinDays`/`hasOpenAuctions` camelCase style and the response field `trust.band`.
- D2 Single band, not multi-select. Gender chips are single-select toggles; bands are contiguous ranges so "good and above" is the only realistic multi-need, and that is a different feature (min-band). YAGNI. A future multi-select would be additive (`trustBand` repeated or comma list).
- D3 Band to score range comes from the policy, not copied into the db. Export `TRUST_BAND_RANGES: Record<TrustBand, {min, max}>` from `trust-score-policy.ts` built from the same constants as `bandFor` (low 0-24, building 25-59, good 60-84, excellent 85-100). A unit test proves `bandFor(score)` lies inside `TRUST_BAND_RANGES[band]` for every score 0..100 and the ranges tile 0..100 with no gap or overlap. This keeps TS and SQL parity: SQL filters `trustScoreSql(a) BETWEEN min AND max`, the response band comes from `bandFor`.
- D4 The shared band list becomes a const array `ATHLETE_SEARCH_TRUST_BANDS` in `shared/src/athlete-search.ts`; `AthleteSearchBand` derives from it (same type as today). The backend contract spec asserts it equals the policy's bands.
- D5 Validation: DTO `trustBand?: string` with `@IsString @MaxLength(20)` like `sort`; the service parses it and throws `InvalidValueError('trust_band_invalid')` plus a `logger.warn`. This follows the existing sort/dir pattern (`<field>_invalid`). The coordinator's example name was `invalid_trust_band`; I chose `trust_band_invalid` for consistency with `sort_invalid`/`dir_invalid`. One-line rename if the owner prefers the other order.
- D6 Where the filter lives. Prisma cannot filter on the computed score, so the filter is applied in the raw SQL path only. The inner `ranked` subquery gets `AND trustScoreSql(a) BETWEEN min AND max` next to `termPredicate`, so filtering happens before ranking and the outer keyset sees only matching rows. That is what keeps the cursor exact: keyset compares against a result set that is already filtered, identical on every page.
- D7 Routing. `name` and `sponsored` sorts currently use Prisma. When `trustBand` is set they must use the raw path. Rather than a second filtering mechanism (an id pre-query would be unbounded), extend `RawSort` with `name` and `sponsored` (sort values `a.name` and `a.lifetime_sponsorship_cents`, keyset casts `::text` and `::int`). `searchAthletes` routes to raw when `isRawSort(sort) || filters.trustBand != null`. Unfiltered `name`/`sponsored` requests keep the existing Prisma path untouched (no retrofit, no behaviour risk on the hot default listing).
- D8 Ordering equivalence. Raw `ORDER BY (sort_value IS NULL), sort_value dir, id dir` matches Prisma `orderBy [{name},{id}]` / `[{lifetimeSponsorshipCents},{id}]` (no nulls in either column, same DB collation within one query as in the parent spec risk 2). The int spec proves it by comparing filtered raw results with unfiltered Prisma results restricted to the band, for every sort and dir.
- D9 Banned athletes are already excluded by `a.is_banned = false`, so they never appear in `low` even though their score is 0.
- D10 Trust sort plus band evaluates the score twice per row (sort value and predicate). Accepted; optimize only if measured (stored indexed score is already the parent follow-up F2 revisit).
- D11 Web: one new chip row labelled "Trust" under the existing chips, four chips using `bandLabel` ("Low trust", "Building trust", "Good standing", "Excellent standing"), single-select toggle like gender. `trustBand` is part of `hasActiveFilters`, "Clear filters", `buildSearchHref` (resets cursor like other filters), the hidden input in `SearchBox` and the API query string. Invalid URL value is dropped silently (same as gender), never an error page.
- D12 Not in scope: min-band ("good or better"), band counts on chips, showing the band filter on the home quick search, a stored/indexed score.

## 4. API contract (pinned; backend and web build against this)

Query: `trustBand` optional, one of `low | building | good | excellent`. Any other string: `400` with message `trust_band_invalid`. Combines with `q`, `raceId`, `division`, `gender`, `raceWithinDays`, `hasOpenAuctions`, `sort`, `dir`, `cursor`, `limit` (AND semantics). Response shape unchanged. Cursor shape unchanged; a cursor is only valid with the same filters it was issued under (already true for every filter).

## 5. Backend design

- `trust-score-policy.ts`: add and export `TRUST_BAND_RANGES`; `bandFor` unchanged.
- `athlete-search-where.ts`: `SearchFilters.trustBand: AthleteSearchBand | null`. Prisma builders ignore it (documented by the routing in the db, tested).
- `athlete-search.db.ts` (only ORM file): routing (D7), `rawSortSource` for `name`/`sponsored`, `trustPredicate(filters)`, keyset casts. `trustScoreSql` untouched and reused.
- `athlete-search.service.ts`: `parseTrustBand`, passes `trustBand` into `filters`.
- DTO: add `trustBand`.
- Hexagonal split respected (no Prisma in service); explicit return types; no usecase layer needed.

## 6. Shared contract slice

`ATHLETE_SEARCH_TRUST_BANDS` const + derived `AthleteSearchBand`. Shared enum spec updated.

## 7. Web design

Files: `athlete-search-api.ts` (param type, query string, reuse shared band list instead of the local `BANDS` literal), `athlete-search-url.ts` (`asTrustBand`, parse, build, `hasActiveFilters`), `FilterChips.svelte` (chip row, clear-filters patch), `SearchBox.svelte` (hidden input), `test-fixtures.ts`. No new component; no new dependency.

## 8. Testing

- Policy: ranges tile 0..100 and agree with `bandFor` for all scores.
- Where/db unit: routing (raw when band set for every sort, Prisma otherwise), SQL fragment contains the band predicate, keyset casts.
- DB integration (real Postgres): boundary athletes at scores 24/25, 59/60, 84/85 land in the right bands (seed profiles from the existing parity seeder); each band returns only its athletes; banned excluded; filter AND other filters (term, division, open auctions); for each sort and both dirs, paging with `limit` 1 and 2 over a filtered set yields every matching athlete exactly once in the same order as the unfiltered listing restricted to the band.
- Service: valid band passes through; unknown band throws `trust_band_invalid` and warns; absent band is null.
- DTO and contract spec: over-long value rejected, error body, 200 shape unchanged.
- Web: url parse/build round trip, invalid value dropped, cursor reset on change, chips toggle on/off and `aria-current`, clear filters removes band, hidden input, api query string.

## 9. Size and ticket split

About 720 lines with tests and docs in total (shared+policy ~70, backend ~400, web ~250). Under the cap in sum but it crosses three layers, so split into three independently mergeable slices (detail in the plan header). The docs are carried by C1.

| Slice | Content | Layer | Est. lines | Depends on |
|---|---|---|---|---|
| C1 | spec, plan, shared band list, policy `TRUST_BAND_RANGES`, specs | docs and contract | ~200 incl. ~130 doc lines | none |
| B1 | DTO, service, where, db routing and SQL, specs incl. int | backend | ~400 | C1 |
| W1 | api client, url state, chips, search box, specs | web | ~250 | C1 |

B1 and W1 run in parallel after C1 (web tests use fake fetch and the pinned contract); deploy backend before web.

## 10. Risks

1. Raw-path generalisation (D7) touches code shared by three existing sorts. Mitigation: unfiltered `name`/`sponsored` stay on Prisma; the equivalence int test (D8).
2. Per-row score aggregation across all eligible athletes for `name`/`sponsored` + band. Same cost class as the shipped trust sort. Revisit with a stored score if slow.
3. Scores move between page requests (a new verified entry crossing a band edge), so a paged walk can skip or repeat an athlete at the boundary. Same already holds for the trust sort; accepted, and documented here.
4. Error code naming differs from the coordinator's example (D5).

## 11. Follow-up tickets (not slices)

- Min-band or multi-select bands.
- Stored, indexed trust score if D10 or risk 2 materialise.
- Band chips on the home quick search (not requested).

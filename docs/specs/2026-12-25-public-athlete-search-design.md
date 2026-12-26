# HYR-89 Public Athlete Search Design

Status: PROPOSED. No interactive Q&A was possible; every decision is planner judgment against the owner's guidance, and deviations from that guidance are called out in section 3 (marked DEVIATION). Product questions are in section 10. Nothing is implemented.

Ticket: HYR-89 "feat(athletes): public athlete search".
Plan: `docs/plans/2026-12-25-public-athlete-search.md`.
Related: HYR-20 (`docs/specs/2026-12-13-hyr-20-public-athlete-profile-design.md`), HYR-21 (public results), HYR-57 / HYR-78 (payout readiness policy).

## 1. Goal

Sponsors and bidders can FIND athletes. Today a sponsor needs a direct profile link or has to browse race leaderboards (which carry no athlete ids by HYR-21 decision). This adds a public, unauthenticated, rate-limited search over the same population the public profile already shows, and a web page `/athletes` to use it, with a quick-search box on the home page.

Out of scope (follow-ups, section 11): trust-score sort (and trust band filter), race picker UI, country filter, accent-insensitive or fuzzy matching (`pg_trgm`), athlete opt-out, sitemap or SEO indexing, search analytics, saved searches.

## 2. Existing pieces (verified in the repo)

- Public profile: `GET /public/athletes/:athleteId` (`src/public-athletes/`), id is a cuid, name shown through `displayName()` ("First L.", HYR-21 decision: no full names publicly), trust via `TrustScoreService.getPublicForAthlete`, visibility rule = not banned AND at least one race entry with bib `VERIFIED` (`PUBLIC_ENTRY_BASE` in `src/public-results/public-entry-where.ts`). Web page `/athletes/[athleteId]` exists and is `noindex`.
- There is NO slug, handle, country or nationality field. `Athlete` has `name`, `lifetimeSponsorshipCents`, `isBanned`, Stripe Connect readiness flags, `emailVerifiedAt`. `Race.location` is a free-text city string. `RaceEntry.division` is an enum of 12 values and `RaceEntry.raceDate` is stored on the entry.
- No `pg_trgm` or any `CREATE EXTENSION` in `prisma/migrations` (grep over `prisma/` finds no `pg_trgm` or `CREATE EXTENSION`). Local Postgres is `postgres:16.15`.
- Trust score is computed on read from four counts (`TrustSignalsDb.loadSignals`, 5 queries per athlete). There is no stored score column.
- Throttling: global `ThrottlerGuard` (60/min), overridden per route with `@Throttle`. Profile route uses 30/min. Real client IP depends on `TRUST_PROXY_HOPS` plus the BFF forwarding `X-Forwarded-For` (HYR-31, `web/src/lib/server/client-ip.ts`). Existing public SSR loaders (`publicResultsApi`, `publicAthleteProfileApi`) do NOT forward the IP, so today every public SSR page shares one throttle bucket (pre-existing, not fixed here, but search must not inherit it, see D12).
- Cursor pattern: `src/public-results/race-cursor.ts` (opaque base64url JSON, `limit + 1` fetch, `cursor_invalid` `InvalidValueError`), list DTO with `limit` default 20 / max 50 and `cursor` max 200 chars. List links in web are `?cursor=` anchors (`RaceList.svelte`).
- Payout readiness policy (HYR-57, HYR-78): auctions for a not-payout-ready athlete are held before opening (`SCHEDULED`), never refunded, athlete is chased by email. Neither spec hides an unready athlete from the public profile or results.
- Web: SvelteKit SSR with Vitest component specs, shared classes in `web/src/lib/ui/ui-classes.ts` (`HERO_CLASS`, `EYEBROW_CLASS`, `CARD_CLASS`, `SELECTED_CHIP_CLASS`, `INPUT_CLASS`, badges), `TrustBadge`, `formatDollars`, `divisionLabel`, `ApiResult`/`sendJson`.

## 3. Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | DEVIATION on path. `GET /public/athletes` (collection root, query string), NOT `/athletes/search`. Web route is `/athletes`. | Every unauthenticated read in this repo lives under `/public/...`. A collection root cannot collide with `GET /public/athletes/:athleteId`, whereas a literal `search` segment would be captured by the `:athleteId` param unless route order is policed. |
| D2 | Postgres only, no extension: Prisma `startsWith`/`contains` with `mode: 'insensitive'` (compiles to `ILIKE`). No `pg_trgm`. | Not present in the repo; creating it needs superuser on managed Postgres and a shadow-DB change. The matching is prefix-based (D4) so a trigram index is not needed for correctness. Sequential scan over `athletes` filtered by an indexed-enough `EXISTS` is fine at MVP volume (low thousands). Revisit with a trigram or `lower(name) text_pattern_ops` index when athletes pass ~50k (follow-up F1). |
| D3 | DEVIATION on "slug". Items carry `id` (the cuid) and the web links to the existing `/athletes/[id]`. No slug. | No slug column exists; adding one needs a uniqueness and rename policy and a profile-route change. Profile URLs already carry the cuid and the share button (HYR-22) publishes it, so search adds no new kind of exposure. NOTE this reverses HYR-20 open question 2 (no public athlete ids in lists); see section 10 Q2. |
| D4 | DEVIATION on name matching, OWNER-DECIDED full-name search (reverses the original first-name-prefix-plus-initial rule). `q` is split on whitespace into tokens (max 5, else `search_query_invalid`); EVERY token must case-insensitively prefix-match some word of the stored name, in any order. | `kowal sam` and `sam kowalski` both match "Sam Kowalski"; `kow` matches too. Per token: `OR[name startsWith tok, name contains ' ' + tok]` (insensitive), AND-ed across tokens. Privacy tradeoff accepted by the owner: HYR-21 shows "First L." only, but surnames are now discoverable by search (`q=kow` returns "Sam K."), so full surnames can be enumerated by probing. The displayed `displayName` stays "First L." and is unchanged. |
| D5 | `q` is optional; absent means browse. Allowed characters: letters, combining marks, space, apostrophe, hyphen, dot (`^[\p{L}\p{M} '.-]+$`), 1 to 50 chars after trim and whitespace collapse. Anything else is 400. | Excludes `%` and `_` so no LIKE wildcard escaping bug can turn `q=%` into "match everyone". Browse is useful for discovery and is bounded by the page cap and throttle. |
| D6 | Visibility = exactly the public-profile rule: athlete not banned and at least one `VERIFIED` race entry (reuse `PUBLIC_ENTRY_BASE`). An athlete the search returns always has a working profile page. | One definition of "public" (HYR-20 D2, D11). Profile and search can never disagree. |
| D7 | Payout-unready, email-unverified, no-open-auction athletes are NOT excluded. | No existing policy hides them (HYR-57/78 hold money, they do not hide people). Excluding unready athletes would (a) make search disagree with the profile page, (b) turn a private financial-setup state (Stripe Connect readiness) into a publicly probeable signal, and (c) hide athletes sponsors could still sponsor once ready. The "open auctions" indicator already tells sponsors who is biddable right now, and unready athletes can never have one because the HYR-57 gate keeps their auctions `SCHEDULED`. |
| D8 | Filters: `raceId` (cuid, verified entry in that race), `division` (12 enum values), `hasOpenAuctions=true`. All three are applied to the SAME verified entry (`raceEntries some { PUBLIC_ENTRY_BASE, raceId?, division?, auctions some OPEN }`), so "Singles Open Men in Chicago with an open auction" cannot be satisfied by three different entries. DEVIATION: param is `raceId` not `race`; `country` is dropped. | `country` has no data: `Race.location` is free text and athlete has no nationality. Faking it with string matching on location would be wrong. Needs a data-model ticket (F5). Param name `raceId` matches the rest of the API. |
| D9 | "Open auction" means an auction with `status = OPEN` and `closeAt > now` on a verified entry. Clock injected for tests. | A closed-but-not-yet-swept auction must not advertise as biddable. |
| D10 | Sorts: `name` (default, ascending, tie-break id) and `sponsored` (lifetime sponsorship cents descending, tie-break id). DEVIATION: no `trust` sort, no "soonest race" sort in MVP (superseded by D17 and D18). | Both sorts are plain columns, so a keyset cursor is exact and index-friendly. Trust is computed from four counts at read time; ordering and paging by it needs a stored/denormalized score or raw SQL, which is its own design (F2). Soonest race needs an aggregate in `ORDER BY` (F3). Residual: ordering by full stored name reveals relative surname order inside a "Sam K." group; accepted as negligible. |
| D11 | Response item = `{ id, displayName, trust { score, band }, lifetimeSponsorshipCents, upcomingRaceCount, hasOpenAuctions }`. Trust via a NEW batch method so one page costs a constant number of queries. `upcomingRaceCount` = verified entries with `raceDate >= now` (not narrowed by the filters). | Fields are a strict subset of the public profile. Calling `getPublicForAthlete` per row would be 5 queries x up to 50 rows per request on an unauthenticated route; unacceptable. Batch must produce identical scores to the single path (integration test proves it). |
| D12 | Throttle 45 per 60 s per IP, `Cache-Control: public, max-age=60`. The web loader forwards the client IP in `X-Forwarded-For` (reusing `resolveClientIp`). | Heavier than the profile read (ILIKE + two counts) but a debounced typist legitimately fires several requests; 30/min would 429 real users, 60/min global default is also its own explicit choice so it cannot drift. Without IP forwarding all SSR users would share ONE bucket of 45/min and the whole site's search would 429 under modest traffic. Production requires `TRUST_PROXY_HOPS >= 1` (already in pre-deploy checklist). |
| D13 | Pagination: opaque cursor, `limit` default 20, hard max 50, fetch `limit + 1`. Cursor encodes `{ sort, value, id }`; a cursor from a different sort or malformed is `400 cursor_invalid`. | Same shape as the race list so web and tests follow an existing pattern. Keyset (not offset) so page 2 is stable while athletes sign up. |
| D14 | Structure: plain hexagonal split, NO usecase. New files in `src/public-athletes/search/`: controller, service, db, dto, cursor, search-term helper, where builder. The existing profile files are not touched except module wiring. `TrustScoreService` gains `getPublicForAthletes(ids)` (+ a batch signals method on `TrustSignalsDb`). | One read operation; the helpers are small pure functions, not an operation that outgrows a service. Keeps `PublicAthletesDb` (profile) from growing a second unrelated query surface. |
| D15 | Brands: `AthleteId`, `RaceId`, `Cents` cast only in the search `*.db.ts`; cursor decode validates via `athleteId()`. Wire types in `shared/` are plain `string`/`number` because the web has no brand infrastructure. | Repo convention. |
| D16 | Web is URL-driven: `/athletes?q=&division=&hasOpenAuctions=1&sort=&raceId=&cursor=`. SSR `load` calls the API. A real `<form method="GET">` makes it work without JS; with JS the input debounces (350 ms) into `goto(..., { replaceState, keepFocus, noScroll })`. Page is `noindex`. | Shareable, back-button-safe, testable, zero client state store. `noindex` matches the profile (HYR-20 D10) until the ToS public-display copy ships. |
| D17 | Web error handling does NOT use SvelteKit `error()` for search failures. The loader returns a discriminated `status` (`ok`, `rate_limited`, `invalid`, `unavailable`) so the search box and filters stay on screen. | A failed search should not replace the page with an error screen and lose the user's query. |
| D18 | Extension (owner decisions): sorts `trust` and `finish`, and the `order` param is renamed `dir`. Invalid `sort` / `dir` are domain errors (`400 sort_invalid`, `400 dir_invalid`), so the DTO accepts plain strings and the service validates against the shared constants. Defaults: `trust` desc, `finish` asc. **`trust`** orders by the public trust score (banned athletes are already excluded). The score is computed in SQL by the exported `trustScoreSql(athleteAlias)` fragment in `athlete-search.db.ts`, same formula as `computeTrustScore`: base 50, +5 per verified entry (cap 3), +5 per verified result (cap 2), +5 per COMPLETED auction (cap 5), -20 per active strike (`excluded_from_count` null or false), clamped 0..100, banned = 0. Every weight and cap is a bound parameter taken from `trust-score-policy.ts`, never a literal. Keyset: cursor `value` is the integer score, tie-break `id`, both following `dir`. **`finish`** requires `raceId` and orders by the athlete's `VERIFIED` result finish time in that race (`MIN` over their verified entries in the race; the schema has no stored position, and times within one race rank identically to positions). Athletes with no verified result in that race (no result, only a pending or rejected one, or no entry-with-result there) form a null group that is last in both directions, ordered by `id` in `dir`. Cursor `value` is the integer seconds or `null`. The response contract is unchanged: no finish time or position is exposed, because it is not part of the public athlete item today and the owner asked for no contract change. | **Why SQL-computed trust instead of a denormalized column:** no write-path maintenance (entries, results, auctions and strikes change in many modules, each would have to refresh the column) and no drift between the stored value and the policy. Cost: a per-query aggregation over the matching athletes (four correlated counts each, all on indexed foreign keys). Fine at MVP volume; revisit with a stored, indexed score if it proves slow. A db integration parity test seeds a mix (caps, clamping, pending/refunded/excluded rows, banned) and asserts SQL score equals `computeTrustScore` from `TrustSignalsDb.loadSignalsBatch` for every athlete. All three raw sorts (`soonest`, `trust`, `finish`) share one `$queryRaw` shape: an inner select computes `sort_value`, an outer select applies the keyset and `ORDER BY (sort_value IS NULL), sort_value dir, id dir`. |

| D17 | Extension (owner decisions): sort `soonest`, `order` param, `gender` and `raceWithinDays` filters; cuid athlete ids stay public. `soonest` key = athlete's nearest `raceDate >= now` among ALL their verified entries (not only entries matching the filters); athletes with no upcoming verified race are always last in both directions. Tie-break `id` follows the chosen direction. Cursor encodes `{ sort, dir, value, id }` where `value` is the ISO date string or `null` (the no-race group) for `soonest`; a cursor whose sort or resolved dir differs from the request is `400 cursor_invalid`. No trust band or country filter (F2, F5). | Prisma cannot `orderBy` a relation `MIN()` aggregate, so `soonest` uses a `$queryRaw` that returns the ordered, filtered page of ids with a keyset (`ORDER BY (next_race IS NULL), next_race dir, id dir`; keyset is `next_race op D OR (next_race = D AND id op I) OR next_race IS NULL`, and `next_race IS NULL AND id op I` inside the null group), then a `findMany` by those ids hydrates the same select as the other sorts and is reordered in memory. Raw SQL stays inside `athlete-search.db.ts` (the only ORM importer, hexagonal split intact); every value is a bound parameter (`Prisma.sql`), `ASC`/`DESC` come from a two-literal switch, never from input. Alternative rejected: loading all filtered ids through Prisma and sorting in memory (unbounded). Name/sponsored sorts keep the plain Prisma `findMany` keyset. Cost: the raw filter SQL mirrors `athlete-search-where.ts`; the int spec asserts both paths agree on the filters. |

## 4. API contract (pinned; backend and web build against this)

`GET /public/athletes`

Query (all optional):

| Param | Type | Rules |
|---|---|---|
| `q` | string | trim, collapse whitespace, 1-50 chars, regex in D5. Empty string is treated as absent. |
| `raceId` | string | non-empty, max 64 (existing id rule) |
| `division` | enum | one of the 12 `RaceDivisionCode` values |
| `hasOpenAuctions` | `"true"` | only the literal `true` is accepted; omit for no filter. `false` is 400 (no tri-state) |
| `sort` | enum | `name` (default), `sponsored`, `soonest`, `trust` or `finish`. Unknown value: 400 `sort_invalid`. `finish` without `raceId`: 400 `race_required_for_finish_sort` |
| `dir` | enum | `asc` or `desc`; unknown value: 400 `dir_invalid`. Omitted defaults: `name` asc, `sponsored` desc, `soonest` asc, `trust` desc, `finish` asc (`defaultDirFor(sort)` in shared). Renamed from `order` in HYR-89; `order` is now an unknown param (400 `validation_failed`) |
| `gender` | enum | `men`, `women`, `mixed`; derived from the division suffix `_MEN` / `_WOMEN` / `_MIXED`; same verified entry as race, division and open filters; ANDed with `division` when both are given |
| `raceWithinDays` | `30` or `90` | only these literals; the same verified entry must have `raceDate` between now and now + N days |
| `trustBand` | enum | `low`, `building`, `good` or `excellent`; only athletes whose current trust score is in that band. Unknown value: 400 `trust_band_invalid`. See the HYR-90 spec |
| `limit` | int | 1-50, default 20 |
| `cursor` | string | max 200, opaque |

200 (`Cache-Control: public, max-age=60`):

```json
{
  "items": [
    {
      "id": "clx...",
      "displayName": "Sam K.",
      "trust": { "score": 65, "band": "good" },
      "lifetimeSponsorshipCents": 1250000,
      "upcomingRaceCount": 2,
      "hasOpenAuctions": true
    }
  ],
  "nextCursor": "eyJ..."
}
```

`nextCursor` is `null` on the last page. `items` may be empty (not an error).

Errors (repo domain-error shape `{ "message": "<code>" }`, plus the Nest validation 400 shape for DTO failures):
- 400 `cursor_invalid`, 400 `search_query_invalid`, 400 `sort_invalid`, 400 `dir_invalid`, 400 `race_required_for_finish_sort` (domain errors, snake_case codes), 400 validation failures for `division`, `gender`, `raceWithinDays`, `limit`, `hasOpenAuctions`, `raceId`.
- 429 throttled.
- Forbidden key regex for the contract test: `email|bib|photo|proof|password|stripe|strike|ban|reason|isAdult|reviewed|payout|connect|document` (same family as the profile contract spec). Exact key sets: top `items,nextCursor`; item `displayName,hasOpenAuctions,id,lifetimeSponsorshipCents,trust,upcomingRaceCount`; trust `band,score`.

Shared wire types and constants live in `shared/src/athlete-search.ts` (section 6) and are the single source of truth for limits, sorts and divisions.

## 5. Backend design

New files in `src/public-athletes/search/`:

- `athlete-search.controller.ts`: `@Controller('public/athletes')`, `@Get()`, `@Header('Cache-Control', ...)`, `@Throttle({ default: { limit: 45, ttl: 60_000 } })`. Declared in `PublicAthletesModule.controllers`.
- `athlete-search.service.ts`: `search(query): Promise<AthleteSearchPage>`. Parses the term (D4/D5), decodes the cursor, calls the db with `limit + 1`, slices, gets trust via `getPublicForAthletes`, maps `displayName`, builds `nextCursor`. No ORM import. Warn logs with ids on cursor failures are not needed (no ids), throws codes only.
- `athlete-search.db.ts`: only Prisma importer. `searchAthletes({ term, raceId, division, openOnly, sort, after, take, now })` returns raw records `{ id: AthleteId, name, lifetimeSponsorshipCents: Cents, upcomingRaceCount, hasOpenAuctions }`. Single `athlete.findMany` using `_count` with a filtered relation for upcoming entries and a `take: 1` filtered `raceEntries` for the open-auction flag, so no N+1.
- `athlete-search-where.ts`: pure builder from the parsed query to `Prisma.AthleteWhereInput` (type-only Prisma import, like `public-entry-where.ts`), incl. keyset clause per sort.
- `search-term.ts`: pure `parseSearchTerm(raw): { tokens } | null`, throws `InvalidValueError('search_query_invalid')`.
- `athlete-search-cursor.ts`: `encode/decode`, throws `InvalidValueError('cursor_invalid')`.
- `dto/athlete-search-query.dto.ts` and `dto/athlete-search-response.ts`.

Trust module (small, own slice): `TrustSignalsDb.loadSignalsBatch(ids)` (2 queries: entries with nested results and completed auctions, plus active strikes grouped) and `TrustScoreService.getPublicForAthletes(ids): Promise<Map<AthleteId, PublicAthleteTrust>>`. Missing athletes are simply absent from the map; the service treats an absent entry as a skipped row with a warn log (athlete deleted between queries). Signals semantics MUST equal `loadSignals` (results and completed sponsorships count across all of the athlete's entries; entries count only `VERIFIED`).

Error handling: unknown filter values are rejected by the DTO (existing `createValidationPipe`); a `raceId` that matches nothing returns an empty page (not 404, avoids a race-existence oracle and keeps stale links benign).

## 6. Shared contract slice

`shared/src/athlete-search.ts` exports: `ATHLETE_SEARCH_SORTS`, `ATHLETE_SEARCH_DIRS`, `defaultDirFor`, `DEFAULT_ATHLETE_SEARCH_LIMIT = 20`, `MAX_ATHLETE_SEARCH_LIMIT = 50`, `ATHLETE_SEARCH_QUERY_MAX_LENGTH = 50`, `ATHLETE_SEARCH_QUERY_PATTERN`, `RACE_DIVISIONS` (ordered), and the wire types `AthleteSearchItem`, `AthleteSearchPage`. Backend contract spec asserts `RACE_DIVISIONS` equals the Prisma `RaceDivision` enum (same pattern as `body-zone-contract.spec.ts`). Web imports from here. This is what lets the web slices run in parallel with the backend.

## 7. Web design

Mobile-first, single column, max width like the profile page (`max-w-4xl`).

- Route `web/src/routes/athletes/+page.server.ts` + `+page.svelte`. `<svelte:head>`: title "Find athletes", `robots noindex`.
- Hero in the pitch/volt style (`HERO_CLASS`, `EYEBROW_CLASS`) with the search form: `<form method="GET" role="search">`, one `type="search"` input (`INPUT_CLASS`, `name="q"`, visible label, `maxlength` from shared), submit button (`PRIMARY_BUTTON_ON_DARK_CLASS`), hidden inputs preserve the other active params.
- Filter chips row below, horizontally scrollable on mobile: "Open auctions" toggle chip, then one chip per division (`divisionLabel`), selected state uses `SELECTED_CHIP_CLASS`, each chip is a link that toggles its param and clears `cursor`. If `raceId` is present a removable chip "Race filter" shows (no race picker in MVP). Sort is a native `<select>` (name, most sponsored) auto-submitting through the same URL logic. "Clear filters" link when anything is active.
- Results: list of `AthleteCard` (`CARD_CLASS`): display name as the link text to `/athletes/{id}`, `TrustBadge`, "Sponsored $X" via `formatDollars` (hidden when 0), "N upcoming races", `BADGE_SUCCESS_CLASS` "Open auctions" badge when true. Whole card is one anchor with visible focus ring.
- Pagination: "Next athletes" anchor to `?...&cursor=` and a "Back to first page" anchor when a cursor is present (same pattern as `RaceList`).
- States: loading (`navigating` from `$app/state` sets `aria-busy` on the list, dims it and shows a polite status "Searching..."), empty (two copies: no results for a query/filters with a clear-filters link; no athletes at all), `rate_limited` ("Too many searches, try again in a minute", `BANNER_WARN_CLASS`), `invalid` (reset link), `unavailable` (`BANNER_DANGER_CLASS` with retry link). Errors and empty announce via `role="status"`/`role="alert"`.
- Debounce: a small `DebouncedNavigator` helper (pure, unit-tested with fake timers) used by the input `oninput`; skips navigation when the trimmed value is unchanged and cancels on unmount. Submit via Enter still works natively.
- Home: both anonymous and authenticated variants get a quick-search `<form action="/athletes" method="GET" role="search">` (input `q`, button) and a "Find athletes" link in the nav list. No JS needed.
- IP forwarding (D12): `+page.server.ts` passes `resolveClientIp(getClientAddress)` to the API factory, which sets `X-Forwarded-For` when non-null.

## 8. Testing

Backend (Vitest, nested `describe` per condition):
- `search-term`: single token, several tokens, more than 5 tokens rejected, extra spaces, accents, disallowed chars (`%`, `_`, digits) rejected, empty means null.
- `athlete-search-cursor`: round trip, malformed, wrong shape, sort mismatch.
- `athlete-search-where`: each filter alone and combined on one entry, keyset clause for both sorts, `PUBLIC_ENTRY_BASE` always present.
- db unit (prisma mock): `take`, ordering, brand casts, now injected. db integration (`*.db.int.spec.ts`): banned excluded, no-verified-entry excluded, unverified bib excluded, division and raceId apply to the same entry, OPEN-but-past-closeAt not counted, `q` token rules (surname `kow` returns Sam Kowalski; `kowal sam` and `sam kowalski` both match; mid-word `owal` does not), `%` and `_` safe, case-insensitivity, paging both sorts across ties with no duplicate or skipped row, upcoming count.
- service: cursor out, `nextCursor` only when `limit + 1` rows, displayName masking, trust composition, absent trust skipped.
- contract: exact key sets, forbidden-key regex, `Cache-Control` and throttle metadata through Nest metadata constants, and an e2e-style check that `GET /public/athletes/:athleteId` still routes to the profile controller.
- trust batch: equality with `loadSignals` for a seeded mix (integration), empty ids short-circuits.

Web: api client (shape validation, status mapping, XFF header set and omitted), loader (each status, URL to query mapping, unknown params dropped), debounce helper (fake timers: coalesces, cancels, skips unchanged), components (`AthleteCard`, `FilterChips`, `SearchBox`, `ResultsList` empty/loading/error/pagination), page spec (noindex, form is GET with name `q`), home spec (quick-search form and nav link in both session states). Not browser-verified by the planner; the builder should run the page once against a seeded DB at 360 px and 1024 px widths.

## 9. Size and ticket split

Estimated about 2,350 lines in total with tests and docs, well over the ~800 cap, so it is split. One layer and one actor per slice (all public). Detail and per-task sizes are in the plan header.

| Slice | Content | Layer | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: this spec and the plan | docs | ~600 | none |
| C1 | `shared/src/athlete-search.ts` constants and wire types, enum contract spec | contract | ~120 | S0 |
| B1 | trust batch: `loadSignalsBatch`, `getPublicForAthletes`, specs incl. int equality | backend | ~220 | S0 |
| B2 | search db layer: term, cursor, where builder, `athlete-search.db.ts`, unit + int specs | backend | ~480 | C1 |
| B3 | service, controller, DTO, module wiring, contract spec | backend | ~430 | B1, B2 |
| W1 | web api client, XFF forwarding, loader, URL-state helpers, debounce helper, specs | web | ~330 | C1 |
| W2 | `/athletes` page: SearchBox, FilterChips, AthleteCard, ResultsList, states, route, specs | web | ~480 | W1 |
| W3 | home quick search, nav links, specs | web | ~130 | W1 |

Parallelism: after S0, C1 and B1 start together; B2 and W1 start after C1 and run in parallel; B3 after B1+B2; W2 and W3 after W1 and in parallel with each other; W-slices never need the backend merged because they test against fake fetch and the pinned contract, but deploy order is backend (B3) before W2/W3 reach production. The web can be merged behind no flag because `/athletes` is simply unlinked until W3.

## 10. Product questions for the owner

1. Name matching privacy (D4): RESOLVED by the owner in favour of full-name search. Full surnames are now discoverable through search although the display stays masked as "First L." (known tradeoff against HYR-21 "no full names publicly").
2. Public ids in a list (D3): HYR-20 deliberately avoided exposing athlete ids in lists. Search and browse reverse that. Is that now wanted? (Ids are already public through shared profile links.) If not, the alternative is a signed or short-lived handle, which is a larger design.
3. Which filters matter most? Delivered: open auctions, division, race. Candidates needing data: country (no field), gender (only implied by division), upcoming-race date window.
4. Ranking: default is alphabetical, optional "most sponsored". Do sponsors want "highest trust" or "next race soonest" (both deferred, F2/F3)? Do athletes with open auctions deserve to rank first by default?
5. Should browse (no `q`, no filter) be allowed publicly, or should the page require at least a query or a filter to avoid being a full directory? Default here: allowed, capped and throttled.
6. Athlete opt-out from search (still open from HYR-20 Q3). Default: no toggle.

## 11. Follow-up tickets (not slices)

- F1 `pg_trgm` / functional index when athlete volume warrants it; accent-insensitive search (`unaccent`).
- F2 (done in HYR-90, see `2026-12-26-hyr-90-trust-band-filter-design.md`) Trust band filter. The trust sort shipped in HYR-89 (D18). Revisit with a stored, indexed score if the per-query aggregation proves slow.
- F3 (done in the HYR-89 extension, see D17) "Soonest upcoming race" sort.
- F4 Race picker and date-window filter in the web UI.
- F5 Country / nationality field on athlete (data model) then `country` filter.
- F6 Link athletes from race leaderboards and results pages, and a "Find athletes" link on `/results`.
- F7 Forward client IP on the other public SSR loaders (results, profile) so they stop sharing one throttle bucket.
- F8 ToS public-display copy, then drop `noindex` and add sitemap.

## 12. Risks

1. Full-name search makes surnames enumerable by probing (`q=a`, `q=ab`, ...) even though display is masked; accepted by the owner (D4). The throttle (D12) is the only brake.
2. Default collation orders upper/lower case per DB setting; cursor and `ORDER BY` use the same collation inside one query so paging stays consistent, but alphabetical feel depends on it.
3. B3 depends on B1 and B2 both merging; if B1 slips, B3 can temporarily fall back to omitting trust only by changing the contract, which is NOT allowed. Keep B1 first.
4. Sequential scan on `athletes` for `q` with an `EXISTS` on entries. Fine now, tracked by F1.
5. Throttle at 45/min is a guess; revisit with real traffic.

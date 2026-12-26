# HYR-91 Athlete Country and Country Filter Design

Status: PROPOSED. No interactive Q&A was possible. The owner has NOT decided the public-display consent model, so every decision below takes the privacy-safe default (opt-in, default off). Decisions made by the planner beyond the coordinator brief are marked PLANNER. Open product questions are in section 10. Nothing is implemented.

Ticket: HYR-91 "athlete country and country filter in search".
Plan: `docs/plans/2026-12-26-hyr-91-athlete-country.md`.
Related: HYR-89 (`docs/specs/2026-12-25-public-athlete-search-design.md`, F5 "country / nationality field then country filter" is this ticket), HYR-20 (public profile), HYR-21 (display name masking).

## 1. Goal

Athletes can state their country in their account profile and choose whether it is shown publicly. When they opt in, the country shows (flag emoji plus ISO code) on search result cards and the public profile, and sponsors can filter `/athletes` by country. An athlete who has not opted in is invisible to every country surface: never in a response, never matched by the filter, never countable in any facet.

Out of scope (section 11): ToS and privacy copy, prompting existing athletes, country facet counts, sort by country, region grouping, signup field, city-level location, backfill.

## 2. Existing pieces (verified in the repo)

- `prisma/schema.prisma` `model Athlete` (table `athletes`): no country, nationality or any profile field beyond `name`. Latest migration is `20261222140000_add_race_entry_payout_pre_open_nudged_at`.
- There is NO athlete profile edit endpoint. Authenticated athlete routes are `athletes/me/connect` (`src/connect/connect.controller.ts`) and `athletes/me/trust` (`src/trust/athlete-trust.controller.ts`), both `@UseGuards(JwtAuthGuard)` with `@CurrentAthleteId()`. `AthletesModule` has no controller; `AuthModule` imports `AthletesModule`, so a controller needing `JwtAuthGuard` must live in its own module that imports `AuthModule` (pattern: `ConnectModule`).
- Web account profile page `web/src/routes/account/profile/+page.svelte` shows name, email, a "View public profile" link and `TrustScorePanel`; it is read-only. Its spec mocks the session and the trust panel (`profile-page.spec.ts`). Authenticated API clients are built as `createXApi(baseUrl, authedFetch)` plus `authedXApi()` (see `web/src/lib/trust/trust-api.ts`, `authed-trust-api.ts`).
- Public search (HYR-89): `src/public-athletes/search/` (`athlete-search.service.ts`, `athlete-search.db.ts`, `athlete-search-where.ts`, `dto/athlete-search-query.dto.ts`, `dto/athlete-search-response.ts`). Two query paths: Prisma `findMany` for `name` and `sponsored`, and `$queryRaw` for `soonest`, `trust`, `finish` (`rawSortSql`, `entryPredicate`, `termPredicate`) which then hydrates through the same Prisma `recordSelect`. The raw path re-implements every filter in SQL, so a new filter must be added in BOTH places.
- Public profile: `src/public-athletes/public-athletes.{controller,service,db}.ts`, DTO `dto/public-athlete-profile-response.ts`. `findProfile` selects `name, isBanned, lifetimeSponsorshipCents`.
- Contract specs assert exact key sets and a forbidden-key regex: `src/public-athletes/search/athlete-search.contract.spec.ts`, `src/public-athletes/public-athletes.contract.spec.ts`. Both must be updated deliberately.
- Shared wire types and constants: `shared/src/athlete-search.ts` (imported as `@hyrox-sponsor/shared/athlete-search`; `shared/package.json` exports `./*` so a new `shared/src/country.ts` is importable as `@hyrox-sponsor/shared/country`). Backend enum parity spec pattern: `src/common/athlete-search-contract.spec.ts`.
- Brand pattern: `src/common/ids.ts`, `src/common/iana-timezone.ts` hold the `Brand<...>` type and the validating constructor in ONE `.ts` file. There are no brand `.d.ts` files in the repo (the only `.d.ts` is `web/src/app.d.ts`). See D2.
- Search and profile responses carry `Cache-Control: public, max-age=60`.
- Web search: URL-driven (`web/src/lib/athlete-search/athlete-search-url.ts` parse/build, `athlete-search-api.ts` query string and response guards, `SearchBox.svelte` form with hidden inputs and the sort `<select>`, `FilterChips.svelte`, `AthleteCard.svelte`, `test-fixtures.ts`). Profile header: `web/src/lib/athletes/ProfileHeader.svelte` (takes only `displayName`).

## 3. Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | Two nullable-safe columns on `Athlete`: `country String?` (`country`) and `countryPublic Boolean @default(false)` (`country_public`). Additive migration, no backfill. | Matches the brief. Separate flag keeps "the athlete told us" distinct from "the athlete agreed to show it", so the private value is never conflated with the public one. |
| D2 | PLANNER, deviation from the brief wording. Brand `CountryCode` lives in `src/common/country-code.ts` as a type AND a validating constructor in one `.ts`, following `iana-timezone.ts` and `ids.ts`, not as a separate type-only `.d.ts`. Two functions: `countryCode(value)` trims, uppercases, checks the assigned list, throws `InvalidValueError('country_invalid')`; `findCountryCode(value)` is the same but returns `null` instead of throwing. | The repo has no brand `.d.ts` files, so a lone `.d.ts` would be the one outlier and global CLAUDE.md allows following project precedent for placement. Easy to flip if the owner prefers the `.d.ts` split. The null-returning variant exists so the db boundary can never 500 a public page if a code is later removed from the list (D9). |
| D3 | The assigned-codes list is ONE hand-maintained constant `COUNTRY_CODES` in `shared/src/country.ts` (the 249 officially assigned ISO 3166-1 alpha-2 codes), imported by backend, web select and filter. No new dependency. A contract spec asserts every code resolves a region name through `Intl.DisplayNames({ type: 'region' }, { fallback: 'none' })`, and that the list is sorted, unique and uppercase two-letter. | One source of truth so backend validation and the web select cannot drift (same idea as `RACE_DIVISIONS`). `Intl` in Node 24 carries CLDR region names, which is a free sanity check against typos without adding a package (no version pin needed). Excluded: exceptional reservations (`EU`, `UK`, `UN`), user-assigned (`XK` Kosovo, `XX`). See Q6. |
| D4 | Privacy invariant, enforced in ONE rule: a country is public iff `countryPublic = true AND country IS NOT NULL`. The rule exists once in `src/athletes/public-country.ts` (`publicCountry(row)` returns `CountryCode | null`), used by both public dbs, and once as the SQL/Prisma filter `countryPublic = true AND country = X`. Every public read path uses one of those two and nothing else. | A single definition means the search card, the search filter and the public profile cannot disagree, and a future surface has an obvious thing to reuse. |
| D5 | Database backstop in the hand-written part of the migration: `CHECK (country IS NULL OR country ~ '^[A-Z]{2}$')` and `CHECK (country_public = false OR country IS NOT NULL)`. | Makes "public without a country" and malformed codes unrepresentable even if a future code path forgets the service rule. Prisma does not model CHECK constraints, so the migration SQL carries them with a one-line comment. |
| D6 | New athlete-facing endpoints in a NEW module `src/athlete-profile/` (controller, service, db, dto), imports `AuthModule` for `JwtAuthGuard`, registered in `AppModule`. Routes: `GET /athletes/me/profile` and `PATCH /athletes/me/profile`. Plain hexagonal split, no usecase. | There is no profile edit endpoint today. Adding to `AthletesModule` would create an import cycle with `AuthModule`. A dedicated narrow `AthleteProfileDb` (select `country, countryPublic`; one update) keeps the module's db surface tiny, per the repo's db-scoping guidance. The name leaves room for future profile fields without a rename. |
| D7 | `PATCH` semantics: body `{ country?: string \| null, countryPublic?: boolean }`; at least one field else `400 profile_update_empty`. `country: null` clears the country AND forces `countryPublic = false` (the athlete cannot be left "public without a country"). `countryPublic: true` when the resulting country is null is `400 country_required_for_public`. Invalid code is `400 country_invalid`. Response is the new state `{ country: string \| null, countryPublic: boolean }`. `GET` returns the same shape. Both `Cache-Control: no-store`. Throttle PATCH 10 per 60 s. | Two independent fields with a rule between them. The server computes the merged final state from the current row, so a client that sends only the checkbox cannot create an invalid combination; the CHECK constraint (D5) covers the race of two concurrent requests. |
| D8 | Public search filter: query param `country` (alpha-2, case-insensitive on input, normalised by `countryCode`). Unknown or malformed value is `400 country_invalid` (domain error, consistent with `sort_invalid`), NOT an empty page. The filter is `countryPublic = true AND country = code` applied on the athlete row, ANDed with the existing filters, in both the Prisma where and the raw SQL predicates. Single value only. | Matches how the other enum-like params fail. Rejecting garbage keeps a stale or hand-typed link loud instead of silently showing "no athletes". Filtering on the athlete row (not on an entry) is correct because country is an athlete attribute, unlike division. Multi-select is a follow-up if sponsors ask. |
| D9 | Response changes (additive, nullable): search item gains `country: string \| null`; public profile gains `country: string \| null`. Value is `publicCountry(row)`: non-null only when opted in. The db uses `findCountryCode`, so an unknown stored code degrades to `null` (hidden) rather than throwing. | Always present key (not omitted) so web guards and contract key-sets are stable. Degrading to null fails closed (hides data) instead of failing open or failing the whole page. |
| D10 | Non-leak is tested at every public seam, not assumed: db int spec seeds an athlete with `country='ES'` and `countryPublic=false` and asserts (a) absent from `country=ES`, (b) `country: null` on the card, (c) `country: null` on the profile, (d) absent from the filter on all three raw sorts, (e) the same athlete appears normally with no filter. Contract specs assert exact key sets include `country` and nothing else new. | The raw-sort SQL is a hand-copy of the where builder, which is exactly where a leak would creep in. |
| D11 | There are no country facet or count endpoints today. This is recorded as an invariant: any future facet, count, "available countries" list or autocomplete MUST be computed over `countryPublic = true` rows only, and its spec must cover the non-opted athlete. | The brief says non-opted athletes must not be countable in facets. Nothing exists to leak yet; the rule is written down so the first facet ticket inherits it. |
| D12 | The country filter UI is a native `<select name="country">` in the existing `SearchBox` form (next to the sort select), with an "Any country" option, auto-submitting through the same URL logic, plus a removable chip in `FilterChips` when active and inclusion in "Clear filters". Options are ALL assigned countries (alphabetical by English name via `Intl.DisplayNames`), not only countries that have athletes. | Works without JS (GET form), reuses the sort-select pattern. Offering only populated countries would need a facet endpoint, which is D11 territory and its own design. Cost: a sponsor can pick a country with zero public athletes and gets the empty state. Accepted for MVP (Q5). |
| D13 | Display: `CountryFlag.svelte` renders the regional-indicator flag emoji (`aria-hidden`) followed by the ISO code as visible text, with `title` set to the English country name. Flag derived by a pure `countryFlag(code)` in `shared/src/country.ts`. Used on `AthleteCard` and `ProfileHeader`; nothing rendered when `country` is null. | Windows desktop browsers render regional indicators as the two letters, so the code text is always present and nothing depends on the emoji. Keeps the card compact. |
| D14 | Account page: new `CountryPanel.svelte` under the trust panel with a labelled `<select>` (with a blank "Not set" option), a "Show my country on my public profile and in search" checkbox (disabled while no country is chosen), a Save button, and polite status text. The copy states the consequence plainly (see section 7). Save error states map the three error codes. | The athlete must understand what ticking does before the app publishes anything about them. Disabling the checkbox without a country mirrors rule D7 in the UI; the server still enforces it. |
| D15 | No signup change, no backfill, no prompt: all existing and new athletes start `country = null`, `countryPublic = false`. They see the country panel only when they visit the account profile page. | Brief. A passive default is the safest consent posture; prompting is Q4. |
| D16 | Never log the country value or the flag; logs carry athlete ids and error codes only (repo logger convention). | The value is personal data and has no debugging value in logs. |
| D17 | Caching: search and profile keep `Cache-Control: public, max-age=60`. After an athlete turns the checkbox off, the country can remain visible in a browser or shared cache for up to 60 s. The account page success message says so. | Changing cache policy for one field is not worth it; a 60 s tail is a stated, small window. Raised to the owner as Q7 in case immediate withdrawal is a legal requirement. |
| D18 | Structure: plain hexagonal split, no usecase. Search edits touch existing files in `src/public-athletes/search/` and `src/public-athletes/`; new code is `src/athlete-profile/*`, `src/athletes/public-country.ts`, `src/common/country-code.ts`, `shared/src/country.ts`. Brand casts only in `*.db.ts`. Wire types in `shared/` stay plain `string`. | Repo convention. |

## 4. API contract (pinned; backend and web build against this)

### 4.1 Athlete profile (authenticated)

`GET /athletes/me/profile` (JWT, `Cache-Control: no-store`):

```json
{ "country": "ES", "countryPublic": true }
```

`PATCH /athletes/me/profile` (JWT, throttle 10 per 60 s, `no-store`). Body keys optional, `country` may be `null`:

```json
{ "country": "ES", "countryPublic": true }
```

200 returns the same shape (the stored state after the update). Errors, repo shape `{ "message": "<code>" }`:
- 400 `profile_update_empty` (neither key present)
- 400 `country_invalid` (not an assigned alpha-2 code)
- 400 `country_required_for_public` (final state would be public without a country)
- 400 Nest validation shape for wrong JSON types (country not a string or null, countryPublic not boolean, unknown key)
- 401 `invalid_token`, 429 throttled.

Normalisation: country is trimmed and uppercased server-side; the stored and returned value is uppercase.

### 4.2 Public search

`GET /public/athletes` gains one optional query param:

| Param | Type | Rules |
|---|---|---|
| `country` | string | max 8 chars at the DTO, then `countryCode()`: trim, uppercase, must be in `COUNTRY_CODES`. Otherwise 400 `country_invalid`. Matches only athletes with `countryPublic = true`. Combines with every other filter and sort; does not affect the cursor shape. |

Item gains `country`:

```json
{ "id": "clx...", "displayName": "Sam K.", "country": "ES",
  "trust": { "score": 65, "band": "good" }, "lifetimeSponsorshipCents": 1250000,
  "upcomingRaceCount": 2, "hasOpenAuctions": true }
```

`country` is `null` for every athlete who has not opted in. Exact item key set becomes `country,displayName,hasOpenAuctions,id,lifetimeSponsorshipCents,trust,upcomingRaceCount`.

### 4.3 Public profile

`GET /public/athletes/:athleteId` gains `country: string | null` (same rule). Exact top-level key set adds `country`.

### 4.4 Shared

`shared/src/country.ts`: `COUNTRY_CODES` (readonly tuple), `type CountryCodeValue`, `isCountryCode(value): value is CountryCodeValue`, `countryFlag(code): string`. `shared/src/athlete-search.ts`: `AthleteSearchItem.country: string | null`. Wire type for the profile endpoints (`AthleteProfileSettings = { country: string | null; countryPublic: boolean }`) lives in `shared/src/athlete-profile.ts` so web and backend share it.

## 5. Backend design

Schema and migration (`prisma/migrations/20261226100000_add_athlete_country/migration.sql`): `ALTER TABLE athletes ADD COLUMN country TEXT, ADD COLUMN country_public BOOLEAN NOT NULL DEFAULT false;` plus the two CHECK constraints (D5). Fully additive, instant on Postgres 16 (constant default, no rewrite), safe to deploy before code.

- `src/common/country-code.ts`: `CountryCode` brand, `countryCode`, `findCountryCode`. Spec beside it.
- `src/athletes/public-country.ts`: `publicCountry({ country, countryPublic }): CountryCode | null` using `findCountryCode`. Pure, no ORM import.
- `src/athlete-profile/`: `athlete-profile.controller.ts` (`@Controller('athletes/me/profile')`, guard, `GET`, `PATCH`), `athlete-profile.service.ts` (read current, apply D7 rules, throw `InvalidValueError`/`BadRequestException` codes, warn log with athlete id), `athlete-profile.db.ts` (only Prisma importer: `findSettings(id)`, `updateSettings(id, data)`), `dto/update-athlete-profile.dto.ts`, `dto/athlete-profile-response.ts`, `athlete-profile.module.ts`. Missing athlete (deleted token holder) is `NotFoundException('athlete_not_found')` with a warn log.
- Search: `AthleteSearchQueryDto.country`; `SearchFilters.country: CountryCode | null`; `athleteSearchWhere` adds `{ countryPublic: true, country }` to the AND list; raw path adds `a.country_public = true AND a.country = ${country}` in `rawSortSql` WHERE (one `countryPredicate` helper next to `termPredicate`); `recordSelect` selects `country` and `countryPublic`; `toRecord` sets `country: publicCountry(row)`; service parses the param with `countryCode`, maps `country` into the item.
- Profile: `findProfile` selects `country, countryPublic`, record gains `country` via `publicCountry`; service returns it; DTO type gains `country: CountryCode | null`.

## 6. Shared contract slice

Described in 4.4. Together with the Prisma column and `CountryCode` brand it forms the first slice (SC1), which both backend slices and both web slices build against.

## 7. Web design

Account profile (`/account/profile`, authenticated athlete):
- `web/src/lib/account-profile/account-profile-api.ts` (`createAccountProfileApi(baseUrl, authedFetch)` with `get()` and `update(patch)`, response guard, `ApiResult`), `authed-account-profile-api.ts`, `CountryPanel.svelte`, `country-options.ts` (alphabetical `{ code, name }[]` via `Intl.DisplayNames('en')`, same module feeds the search select).
- `CountryPanel` states: loading (skeleton text), loaded, saving (button disabled, `aria-busy`), saved ("Saved. Changes can take up to a minute to show on public pages."), error (`role="alert"`, mapped copy for `country_invalid`, `country_required_for_public`, generic). Panel placed after `TrustScorePanel` in `+page.svelte`.
- Draft copy (final copy is Q2): heading "Country"; select label "Your country"; checkbox label "Show my country on my public profile and in athlete search"; helper "Off by default. When on, your country flag and code appear next to your name on your public profile and in search results, and sponsors can filter by it. Your name is still shown as first name and last initial." Turning the checkbox on while no country is chosen is prevented (disabled).

Public (`/athletes`, `/athletes/[athleteId]`):
- `athlete-search-url.ts`: `country` param parsed against `COUNTRY_CODES` (unknown values dropped to null, same as `division`), built into the href, counted by `hasActiveFilters`; `AthleteSearchParams.country: CountryCodeValue | null`. `athlete-search-api.ts`: `toQueryString` sends `country`; `isItem` accepts `country: string | null`.
- `SearchBox.svelte`: "Country" `<select name="country">` (label visible, "Any country" first), hidden input preserved when the select is not the changed control, auto-submit through the existing sort handler. `FilterChips.svelte`: selected chip "Country: <flag> <code> x" (link removes it); "Clear filters" also clears country.
- `CountryFlag.svelte` (D13) in `AthleteCard` (next to the name) and `ProfileHeader` (new optional `country` prop; the profile loader and `athlete-profile-api.ts` guard pass it through).
- Empty state copy unchanged; when a country filter is active and results are empty the existing "no results with a clear-filters link" copy applies.

## 8. Testing

Backend (Vitest, nested `describe` per condition):
- `country-code`: valid, lowercase and padded input normalised, unknown (`ZZ`, `UK`, `XK`), wrong length, non-letters; `findCountryCode` returns null instead of throwing.
- `public-country`: opted in with a country, opted in with unknown code (null), not opted in (null even when set), no country.
- `athlete-profile` service: set country, set both, clear country forces `countryPublic=false`, flag-only update, public without a country rejected, empty patch rejected, invalid code, missing athlete. DTO spec: types, null accepted, unknown key rejected. Controller: guard metadata, no-store, throttle metadata, 401 without id. Db unit with prisma mock.
- Search where builder: `country` clause present with `countryPublic: true`, absent when null, combined with other filters. Db unit: raw SQL includes the predicate for each of `soonest`, `trust`, `finish`. Db integration (D10): the full non-leak matrix, plus opted-in athlete matched case-insensitively (`es`), country plus sort and paging across pages, banned athlete with public country excluded, DB CHECK constraints reject malformed code and public-without-country.
- Service: invalid `country` is `country_invalid`, item carries `country`. Contract specs: exact key sets (item, profile, profile settings), forbidden-key regex unchanged, no `countryPublic` key in any PUBLIC response.
- Migration: apply on a copy of an existing schema through the integration run; defaults verified by the int spec creating an athlete without the columns.
- Shared: `country.spec.ts` (list integrity, `isCountryCode`, `countryFlag` for `ES` and invalid input), backend contract spec (list vs `Intl.DisplayNames`).

Web (Vitest + testing-library): account api client (shape guard, status mapping, PATCH body only contains changed keys), `CountryPanel` (each state, checkbox disabled without a country, error code copy, saved copy), profile page spec (panel rendered), url helpers (parse drops unknown, build includes, active-filter count), search api (query string, item guard accepts null and string), `SearchBox` (select present, hidden input handling), `FilterChips` (chip and clear), `CountryFlag` (visible code, `aria-hidden` flag, `title`, renders nothing for null), `AthleteCard` and `ProfileHeader` with and without country, profile loader passes country. Not browser-verified by the planner; the builder should check `/account/profile` and `/athletes?country=ES` at 360 px and 1024 px against a seeded DB.

## 9. Size and ticket split

Estimated about 2,300 lines in total including tests and docs, over the ~800 cap, so it is split. Actor and layer per slice in the plan header.

| Slice | Content | Layer / actor | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: this spec and the plan | docs | ~450 | none |
| SC1 | Prisma column, migration with CHECKs, `CountryCode` brand, `shared/src/country.ts`, shared wire types, specs | schema + contract | ~320 | S0 |
| B1 | `athlete-profile` module: GET/PATCH `/athletes/me/profile`, specs | backend, athlete | ~430 | SC1 |
| B2 | public search filter and item field, public profile field, `publicCountry`, int non-leak matrix, contract specs | backend, public | ~400 | SC1 |
| W1 | account profile `CountryPanel`, api client, page wiring, specs | web, athlete | ~380 | SC1 (B1 to deploy) |
| W2 | search country select, chip, url/api params, `CountryFlag`, card and profile header, specs | web, public | ~380 | SC1 (B2 to deploy) |

Parallelism: after SC1 merges, B1, B2, W1, W2 are four independent branches (web tests use fake fetch and the pinned contract). Deploy order: SC1 first (additive migration, safe alone), then B1 and B2 in any order, then W1 and W2. Before W1 and B1 ship, nobody can opt in, so B2 and W2 are inert (all countries null, filter returns empty) and safe to ship early. Follow-ups in section 11 are tickets, not slices.

## 10. Product questions for the owner

1. Consent model (D1, D4): is a per-field opt-in checkbox (default off) the intended final model, or should opting in be tied to a broader "public profile" consent that also covers future fields? Is country considered personal data requiring recorded consent (timestamp of opt-in, like `tosAcceptedAt`)? Current design stores only the boolean.
2. UI copy: approve or rewrite the account panel helper text and checkbox label (section 7), and the "up to a minute" wording.
3. ToS and privacy policy: public display of country needs wording in the ToS or privacy notice. Untouched here (`CURRENT_TOS_VERSION` unchanged, no re-acceptance flow). Needs a separate ticket (section 11 F1) and a decision on whether it must ship before the opt-in goes live.
4. Prompting existing athletes: default is passive (they discover the panel). Should existing athletes get an email or an account-page banner? Would a nudge create consent-by-nagging concerns?
5. Filter semantics: (a) null/unset or non-opted athletes never match any country, so there is no "unknown country" option; confirm. (b) The select lists all countries including ones with no public athletes; is a populated-only list (needs a safe facet) wanted? (c) Single country only, or multi-select? (d) Should an invalid `country` param be a 400 (current) or an ignored filter?
6. Country list scope: ISO 3166-1 only (249). Kosovo (`XK`, user-assigned) and territories with their own codes (e.g. `HK`, `PR`, `GI` are included as assigned) may matter to Hyrox athletes. Nationality versus country of residence: the label says "Your country"; which does the owner mean? The field name is `country` either way.
7. Withdrawal latency (D17): is a 60 s public cache tail acceptable for opt-out, or must it be immediate (drop the shared cache for these two routes)?
8. Displaying country on race leaderboards and results (HYR-21 decided no athlete identity there): out of scope here, confirm.

## 11. Follow-up tickets (not slices)

- F1 ToS and privacy-policy copy for public country display (owner-gated, may block go-live).
- F2 Prompt or banner for existing athletes (depends on Q4).
- F3 Country facet counts or populated-countries list, computed over `countryPublic = true` only (D11).
- F4 Partial index on `(country) WHERE country_public` if the filter proves slow (sequential scan is fine at MVP volume).
- F5 Multi-country filter, region grouping, sort by country.
- F6 Country on leaderboards and share text, if the owner wants it.
- F7 Opt-in timestamp or consent audit trail if Q1 requires it.

## 12. Risks

1. Raw-sort SQL is a hand copy of the Prisma filter. A missed `country` predicate in one of the three raw sorts would return non-matching athletes (a correctness bug, and for the opt-in rule a potential leak). Mitigation: one `countryPredicate` helper, and the int spec runs the filter under all five sorts.
2. Any future public surface that selects `country` directly instead of `publicCountry` leaks. Mitigation: D4 single rule, plus the contract specs fail on unexpected keys.
3. Hand-maintained country list can drift from reality (new ISO code, rename). Mitigation: `findCountryCode` degrades to hidden, list lives in one file, spec cross-checks `Intl`.
4. Search filter cardinality: anyone can enumerate which countries have public athletes by probing the filter. This is intended (opted-in data), but with `browse` allowed it makes opted-in athletes enumerable by country; throttled at 45/min.
5. Consent and legal posture are undecided (Q1, Q3). Shipping W1 before F1 may be a policy problem even though code is safe by default.
6. Windows emoji flags render as letters (D13 mitigates).

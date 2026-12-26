# Athlete Country and Country Filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Athletes set an optional country in their account profile and may opt in to show it publicly; when they do, it appears (flag + ISO code) on search cards and the public profile, and `GET /public/athletes?country=XX` filters by it. Non-opted athletes never leak through any public surface.

**Architecture:** Two additive columns on `Athlete` (`country`, `country_public`) with CHECK constraints. One `CountryCode` brand plus one shared assigned-codes list (`shared/src/country.ts`). One privacy rule (`publicCountry`) reused by the search and profile dbs, and one filter rule (`country_public = true AND country = X`) applied in BOTH the Prisma where and the raw-sort SQL. New `src/athlete-profile/` module for the authenticated `GET/PATCH /athletes/me/profile`. Web: `CountryPanel` on `/account/profile`, country select/chip/flag on `/athletes` and the public profile.

**Tech Stack:** NestJS 12, Prisma 6 (Postgres 16), Vitest (`vitest-mock-extended`), class-validator, SvelteKit + Svelte 5 + Tailwind, `@testing-library/svelte`. No new dependencies, so no version pins.

**Spec:** `docs/specs/2026-12-26-hyr-91-athlete-country-design.md`. Assumes every decision in spec section 3. If D4 (privacy rule), D7 (PATCH semantics) or D8 (400 on invalid filter) change, stop and re-plan the affected slice. The owner has NOT decided the consent model; everything here is the opt-in, default-off posture.

## Proposed ticket split (each independently mergeable; one layer and one actor each)

Total about 2,300 lines with tests and docs, over the ~800 cap, so it is split.

| Slice | Tasks | Layer / actor | Est. lines | Depends on |
|---|---|---|---|---|
| S0 | docs: spec and this plan | docs | ~450 | none |
| SC1 | Tasks 1-3: schema + migration, `CountryCode` brand, shared country contract | schema + contract | ~320 | S0 |
| B1 | Tasks 4-6: `athlete-profile` module (GET/PATCH `/athletes/me/profile`) | backend, athlete | ~430 | SC1 |
| B2 | Tasks 7-10: public search filter + field, public profile field, non-leak matrix | backend, public | ~400 | SC1 |
| W1 | Tasks 11-13: account profile `CountryPanel` | web, athlete | ~380 | SC1 |
| W2 | Tasks 14-17: search country select, chip, flag, card, profile header | web, public | ~380 | SC1 |

Parallelism: SC1 first (alone it is safe to deploy: additive migration, nothing reads the columns). After SC1, B1, B2, W1, W2 are four independent branches; web slices test against fake fetch and the pinned contract (spec section 4). Backend and web are independent in code, but deploy order is B1 before W1 and B2 before W2. B2 and W2 are inert until B1 and W1 let someone opt in (all countries null, filter returns empty). Follow-ups (spec section 11) are separate Linear tickets, not slices. If any slice passes ~700 lines, cut at the nearest task boundary.

## Global Constraints

- Privacy invariant (spec D4): a country is public iff `country_public = true AND country IS NOT NULL`. No public code path may select or return `country` without going through `publicCountry`, and no public filter may match without `country_public = true`. `countryPublic` itself is NEVER returned by a public endpoint.
- Never log the country value (D16); log athlete ids and codes only.
- Error codes: `country_invalid`, `country_required_for_public`, `profile_update_empty`, `athlete_not_found`. snake_case, readable detail goes to the logger; pure helpers throw the code only and never log.
- Brand casts (`countryCode`, `findCountryCode`, `athleteId`) only in `*.db.ts` (and the validating constructors themselves). Services have no Prisma import (`npm run lint:arch`). Wire types in `shared/` are plain `string`.
- No barrel files; import from the specific file. Explicit return types; no single-letter variables; braces and own-line bodies; blank line before `if/for/while/return/throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Tests: nested `describe` per condition ("when ..."), short `it` titles stating only the outcome, shared setup in that `describe`'s `beforeEach`.
- Conventional commits (`feat(athletes): ...`, `test(...)`, `docs(...)`). Verify before staging: `npm run verify:fast` at repo root. Stage and stop; do not commit without the owner's go-ahead per CLAUDE.md (the commit steps below are for the executor once approved).
- ToS copy and `CURRENT_TOS_VERSION` are NOT touched (follow-up F1).
- No backfill, no signup change (D15).

---

## Slice SC1: schema and contract

### Task 1: Prisma columns and migration

**Files:**
- Modify: `prisma/schema.prisma` (`model Athlete`)
- Create: `prisma/migrations/20261226100000_add_athlete_country/migration.sql`

**Interfaces:** Produces columns `country String? @map("country")` and `countryPublic Boolean @default(false) @map("country_public")` on `Athlete`; regenerated Prisma client types.

- [ ] Add the two fields next to `name` (column names `country`, `country_public`).
- [ ] Generate the migration with `npx prisma migrate dev --create-only --name add_athlete_country`, then rename the folder to `20261226100000_add_athlete_country` if the timestamp is not later than the latest existing one.
- [ ] Append by hand to the SQL: `CHECK (country IS NULL OR country ~ '^[A-Z]{2}$')` and `CHECK (country_public = false OR country IS NOT NULL)` as named constraints, with a one-line comment that Prisma does not model them.
- [ ] Apply: `npx prisma migrate dev`, then `npx prisma generate`.
- [ ] Failing-first int spec is part of Task 10 (it needs the search db); here verify with `npx prisma migrate status` and a quick `psql` insert showing both CHECKs reject (`'es'`, `country_public=true` with null country).
- [ ] Stage: `git add prisma`.

### Task 2: `CountryCode` brand and validating constructors

**Files:**
- Create: `src/common/country-code.ts`
- Create: `src/common/country-code.spec.ts`

**Interfaces:**
- Consumes: `COUNTRY_CODES` / `isCountryCode` from Task 3 (write Task 3's list first or in the same commit).
- Produces: `type CountryCode = Brand<string, 'CountryCode'>`, `countryCode(value: string): CountryCode` (trim, uppercase, must be assigned, else `InvalidValueError('country_invalid')`), `findCountryCode(value: string | null): CountryCode | null` (same rule, `null` instead of a throw, `null` input returns `null`).

- [ ] Write the failing spec first. `describe` blocks: when the code is valid (`ES`), when lowercase or padded (` es `), when unknown (`ZZ`, `UK`, `XK`), when wrong length or non-letters (`E`, `ESP`, `E1`, empty), and for `findCountryCode` when the value is null, invalid, valid.
- [ ] Run `npx vitest run src/common/country-code.spec.ts`, expect FAIL.
- [ ] Implement following the shape of `src/common/iana-timezone.ts`. Import the list from `@hyrox-sponsor/shared/country`.
- [ ] Run again, expect PASS. Stage.

### Task 3: Shared country contract

**Files:**
- Create: `shared/src/country.ts`
- Create: `shared/src/country.spec.ts`
- Create: `shared/src/athlete-profile.ts`
- Modify: `shared/src/athlete-search.ts` (`AthleteSearchItem.country: string | null`)
- Modify: `shared/src/athlete-search.spec.ts` only if it asserts the item shape
- Create: `src/common/country-contract.spec.ts`

**Interfaces:**
- Produces: `COUNTRY_CODES` (sorted, readonly tuple of the 249 assigned alpha-2 codes, no `EU`, `UK`, `UN`, `XK`, `XX`), `type CountryCodeValue`, `isCountryCode(value: string): value is CountryCodeValue`, `countryFlag(code: string): string` (regional indicator pair, empty string for invalid input); `type AthleteProfileSettings = { country: string | null; countryPublic: boolean }` in `shared/src/athlete-profile.ts`.

- [ ] Write failing `shared/src/country.spec.ts`: list is unique, sorted, all `^[A-Z]{2}$`, length 249; `isCountryCode` true for `ES` and false for `es`, `UK`, `XK`; `countryFlag('ES')` equals the two regional indicator code points for E and S, `countryFlag('zz9')` is empty.
- [ ] Write failing `src/common/country-contract.spec.ts` (pattern of `athlete-search-contract.spec.ts`): every code resolves a name through `new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })`.
- [ ] Run `cd shared && npx vitest run` and the backend spec, expect FAIL.
- [ ] Implement `country.ts` (list typed as a const tuple, split into several lines), `athlete-profile.ts`, and the `country` field on `AthleteSearchItem`.
- [ ] Run both, expect PASS. Run `npm run verify:fast`. Stage.
- [ ] Commit messages (once approved): `feat(shared): add country list and athlete country contract`, `feat(athletes): add country columns`, `feat(common): add country code brand`.

---

## Slice B1: authenticated profile edit (backend, athlete)

### Task 4: DTOs and response types

**Files:**
- Create: `src/athlete-profile/dto/update-athlete-profile.dto.ts`
- Create: `src/athlete-profile/dto/update-athlete-profile.dto.spec.ts`
- Create: `src/athlete-profile/dto/athlete-profile-response.ts`

**Interfaces:**
- Produces: `UpdateAthleteProfileDto { country?: string | null; countryPublic?: boolean }` (`@IsOptional()` lets `null` and `undefined` through; `country` is `@IsString @MaxLength(8)` when present; `countryPublic` is `@IsBoolean`); `AthleteProfileResponse { country: CountryCode | null; countryPublic: boolean }`.

- [ ] Failing DTO spec first, using the existing `createValidationPipe` the same way sibling DTO specs do (`src/auth/dto/verify-email.dto.spec.ts`): accepts each field alone, accepts `country: null`, rejects number country, rejects string `countryPublic`, rejects unknown keys, rejects country over 8 chars.
- [ ] Run, expect FAIL; implement; expect PASS.

### Task 5: Db and service

**Files:**
- Create: `src/athlete-profile/athlete-profile.db.ts`, `src/athlete-profile/athlete-profile.db.spec.ts`
- Create: `src/athlete-profile/athlete-profile.service.ts`, `src/athlete-profile/athlete-profile.service.spec.ts`

**Interfaces:**
- Db (only Prisma importer): `findSettings(id: AthleteId): Promise<{ country: CountryCode | null; countryPublic: boolean } | null>` (select only those two columns, uses `findCountryCode`), `updateSettings(id: AthleteId, data: { country: CountryCode | null; countryPublic: boolean }): Promise<{ country: CountryCode | null; countryPublic: boolean } | null>` (`updateMany` by id so a missing row returns `null`, then reads back). No domain throws.
- Service: `get(id)`, `update(id, dto)` returning `AthleteProfileResponse`. Rules (spec D7): empty patch is `BadRequestException('profile_update_empty')`; `country` normalised through `countryCode` (throws `country_invalid`); `country: null` forces `countryPublic = false`; resulting public-without-country is `BadRequestException('country_required_for_public')`; missing athlete is `NotFoundException('athlete_not_found')`. Warn logs with athlete id only, never the country.

- [ ] Failing service spec first with `describe` per condition: when only country is set, when only the flag is set and a country already exists, when the flag is set and no country exists, when country is cleared while public, when both fields are sent, when the patch is empty, when the code is invalid or lowercase, when the athlete is missing. Mock the db with `mockDeep`.
- [ ] Failing db spec: select shape, update shape, brand/`findCountryCode` mapping (unknown stored code reads as `null`), missing row returns `null`.
- [ ] Run `npx vitest run src/athlete-profile`, expect FAIL. Implement; expect PASS.

### Task 6: Controller, module, wiring

**Files:**
- Create: `src/athlete-profile/athlete-profile.controller.ts`, `src/athlete-profile/athlete-profile.controller.spec.ts`
- Create: `src/athlete-profile/athlete-profile.module.ts`
- Modify: `src/app.module.ts` (register `AthleteProfileModule`)
- Create: `src/athlete-profile/athlete-profile.db.int.spec.ts`

**Interfaces:**
- Controller `@Controller('athletes/me/profile')`, `@UseGuards(JwtAuthGuard)`, `GET` and `PATCH` with `@Header('Cache-Control', 'no-store')`, PATCH `@Throttle({ default: { limit: 10, ttl: 60_000 } })`, `UnauthorizedException('invalid_token')` when `@CurrentAthleteId()` is undefined (same shape as `AthleteTrustController`).
- Module imports `AuthModule`; providers `AthleteProfileService`, `AthleteProfileDb`.

- [ ] Failing controller spec: delegates, 401 without athlete id, metadata for guard, no-store and throttle read via Nest reflection constants (pattern in the existing search contract spec).
- [ ] Failing integration spec (real Postgres, repo `*.db.int.spec.ts` pattern): defaults on a fresh athlete are `null`/`false`; set and clear round trip; the CHECK constraints reject a public-without-country write issued straight through Prisma.
- [ ] Implement, wire into `AppModule`. Run `npx vitest run src/athlete-profile`, then `npm run test:int -- athlete-profile` (use the repo's int command from `package.json`), `npm run lint:arch`, `npm run verify:fast`. Stage.
- [ ] Commit (once approved): `feat(athletes): add athlete profile country endpoints`.

---

## Slice B2: public search and profile (backend, public)

### Task 7: Public country rule

**Files:**
- Create: `src/athletes/public-country.ts`, `src/athletes/public-country.spec.ts`

**Interfaces:** `publicCountry(row: { country: string | null; countryPublic: boolean }): CountryCode | null` using `findCountryCode`. Pure, no ORM import.

- [ ] Failing spec: when opted in with a valid code returns it; when opted in with an unknown code returns null; when NOT opted in returns null even if a country is stored; when no country returns null.
- [ ] Implement, expect PASS.

### Task 8: Where builder, raw SQL and DTO

**Files:**
- Modify: `src/public-athletes/search/dto/athlete-search-query.dto.ts` (+ `.spec.ts`): `country?: string` (`@IsOptional @IsString @MaxLength(8)`)
- Modify: `src/public-athletes/search/athlete-search-where.ts` (+ `.spec.ts`): `SearchFilters.country: CountryCode | null`, AND clause `{ countryPublic: true, country }`
- Modify: `src/public-athletes/search/athlete-search.db.ts` (+ `athlete-search.db.spec.ts`): `countryPredicate(filters)` helper beside `termPredicate`, placed in the `rawSortSql` WHERE; `recordSelect` selects `country` and `countryPublic`; `AthleteSearchRecord.country: CountryCode | null` set via `publicCountry` in `toRecord`

- [ ] Failing where spec: clause present with `countryPublic: true` when set, absent when null, combined with term and entry filters.
- [ ] Failing db unit spec: for each of `soonest`, `trust`, `finish` the generated SQL contains `a.country_public = true` and binds the code; for the Prisma path the where contains the clause; `toRecord` hides country when not opted in.
- [ ] Run `npx vitest run src/public-athletes/search`, expect FAIL. Implement; expect PASS.

### Task 9: Service, response type, profile read

**Files:**
- Modify: `src/public-athletes/search/athlete-search.service.ts` (+ spec): parse `query.country` with `countryCode` into filters (invalid is `country_invalid`), map `country` into the item
- Modify: `src/public-athletes/search/dto/athlete-search-response.ts`: `country: CountryCode | null`
- Modify: `src/public-athletes/public-athletes.db.ts` (+ spec): select `country`, `countryPublic`; `ProfileRecord.country` via `publicCountry`
- Modify: `src/public-athletes/public-athletes.service.ts` (+ spec) and `dto/public-athlete-profile-response.ts`: `country: CountryCode | null`

- [ ] Failing service specs: when `country` is invalid; when valid it reaches the db as a branded value; when the row has a country the item carries it; when null the item has `country: null`. Profile service: carries `country`.
- [ ] Run, expect FAIL. Implement; expect PASS.

### Task 10: Contract specs and non-leak matrix

**Files:**
- Modify: `src/public-athletes/search/athlete-search.contract.spec.ts` (exact item key set adds `country`; forbidden regex unchanged; assert no `countryPublic` anywhere)
- Modify: `src/public-athletes/public-athletes.contract.spec.ts` (top-level key set adds `country`)
- Modify: `src/public-athletes/search/athlete-search.db.int.spec.ts`
- Modify: `src/public-athletes/public-athletes.db.int.spec.ts`

- [ ] Add the int matrix (spec D10) as nested `describe`s with seeded athletes: A opted in `ES`, B `country='ES'` with `countryPublic=false`, C no country, D opted in `FR`, E banned and opted in `ES`. Assert, for sorts `name`, `sponsored`, `soonest`, `trust` and `finish` (with a raceId): `country=ES` returns only A; B is absent; B's card (no filter) has `country: null`; A's card has `ES`; lowercase `es` input works; paging across pages with `limit=1` and `country=ES` yields no duplicates or gaps; E excluded; B's public profile has `country: null`, A's has `ES`; opting B in (update row) makes it appear.
- [ ] Run unit specs, then `npm run test:int` for the two int specs, `npm run lint:arch`, `npm run verify:fast`. Stage.
- [ ] Commit (once approved): `feat(athletes): add public country filter and field`.

---

## Slice W1: account profile country panel (web, athlete)

### Task 11: Account profile api client

**Files:**
- Create: `web/src/lib/account-profile/account-profile-api.ts`, `.spec.ts`
- Create: `web/src/lib/account-profile/authed-account-profile-api.ts` (same shape as `web/src/lib/trust/authed-trust-api.ts`)

**Interfaces:** `createAccountProfileApi(baseUrl, authedFetch)` with `get(): Promise<ApiResult<AthleteProfileSettings>>` (`GET /athletes/me/profile`) and `update(patch: Partial<AthleteProfileSettings>): Promise<ApiResult<AthleteProfileSettings>>` (`PATCH`, JSON body of only the provided keys). Response guard rejects malformed shapes with `REQUEST_FAILED`. Uses `sendJson` from `web/src/lib/results/api-result.ts` and `AthleteProfileSettings` from `@hyrox-sponsor/shared/athlete-profile`. Error code extraction: reuse the existing helper in `web/src/lib/auth/error-code.ts` if it fits, otherwise follow `connect-errors.ts`.

- [ ] Failing spec: `get` success, malformed body, non-ok status mapping, `update` sends only changed keys and method `PATCH`, surfaces `country_required_for_public` and `country_invalid` codes.
- [ ] Implement; expect PASS (`cd web && npx vitest run src/lib/account-profile`).

### Task 12: Country options helper and `CountryPanel`

**Files:**
- Create: `web/src/lib/account-profile/country-options.ts`, `.spec.ts`
- Create: `web/src/lib/account-profile/account-profile-copy.ts`, `.spec.ts` (error code to message map, helper text constants)
- Create: `web/src/lib/account-profile/CountryPanel.svelte`, `CountryPanel.spec.ts`

**Interfaces:**
- `countryOptions(): { code: CountryCodeValue; name: string }[]` sorted by English name via `Intl.DisplayNames(['en'], { type: 'region' })`; `countryName(code): string`. Also consumed by W2 (if W2 lands first, W2 creates this file and W1 rebases; call it out in the PR).
- `CountryPanel` props `{ api: AccountProfileApi }`. Select labelled "Your country" with a "Not set" option; checkbox labelled per spec section 7, disabled while no country is selected; Save button disabled while unchanged or saving; `aria-busy` while saving; `role="status"` for loading and success, `role="alert"` for errors; checking the box then clearing the country unchecks it client-side too. Shared classes only (`INPUT_CLASS`, `LABEL_CLASS`, `HINT_CLASS`, `PRIMARY_BUTTON_CLASS`, `BANNER_*`).

- [ ] Failing component spec with `describe` per state: loading, loaded without country, loaded public, saving, saved, error with each code, checkbox disabled without a country, clearing the country unchecks the box, unchanged disables Save, update called with only changed keys.
- [ ] Failing options spec: sorted by name, 249 entries, `ES` maps to "Spain".
- [ ] Implement; expect PASS.

### Task 13: Page wiring

**Files:**
- Modify: `web/src/routes/account/profile/+page.svelte` (render `CountryPanel` with `authedAccountProfileApi()` below `TrustScorePanel`)
- Modify: `web/src/routes/account/profile/profile-page.spec.ts` (+ a stub like `profile-page-stub.svelte` for the panel so the existing mocks keep working)

- [ ] Failing page spec: the panel is rendered for an authenticated athlete; existing "View public profile" link test still passes.
- [ ] Implement. Run `cd web && npx vitest run src/routes/account/profile src/lib/account-profile`, `npm run verify:fast`. Stage.
- [ ] Manual check by the builder: run the app against a seeded DB, save a country, tick the box, reload, 360 px and 1024 px.
- [ ] Commit (once approved): `feat(web): add country setting to account profile`.

---

## Slice W2: public search UI and profile header (web, public)

### Task 14: URL and api params

**Files:**
- Modify: `web/src/lib/athlete-search/athlete-search-api.ts` (+ spec): `AthleteSearchParams.country: CountryCodeValue | null`, `toQueryString` sends `country`, `isItem` accepts `country: string | null`
- Modify: `web/src/lib/athlete-search/athlete-search-url.ts` (+ spec): parse via `isCountryCode(search.get('country')?.toUpperCase())`, unknown becomes null; `buildSearchHref` includes it; `hasActiveFilters` counts it
- Modify: `web/src/lib/athlete-search/test-fixtures.ts`: `DEFAULT_PARAMS.country = null`, `athleteItem` default `country: null`
- Modify existing specs that spread `DEFAULT_PARAMS` only if types force it (loader spec)

- [ ] Failing specs: parse drops unknown and lowercase is normalised; build omits when null; query string includes it; item guard accepts `null` and `'ES'`, rejects a number.
- [ ] Implement; expect PASS.

### Task 15: `CountryFlag` and card

**Files:**
- Create: `web/src/lib/athletes/CountryFlag.svelte`, `CountryFlag.spec.ts`
- Modify: `web/src/lib/athlete-search/AthleteCard.svelte`, `AthleteCard.spec.ts`

**Interfaces:** `CountryFlag` prop `{ country: string | null }`; renders nothing for null; otherwise a span with the emoji flag (`aria-hidden="true"`), the visible code, and `title` of the English name via `countryName` (from Task 12's `country-options.ts`; if W1 has not merged, create it here with its spec and note it in the PR).

- [ ] Failing specs: renders nothing when null; renders code text and `title="Spain"` for `ES`; flag is aria-hidden; card shows it next to the name when present and not when null.
- [ ] Implement; expect PASS.

### Task 16: Search form select, chip, clear

**Files:**
- Modify: `web/src/lib/athlete-search/SearchBox.svelte`, `SearchBox.spec.ts`
- Modify: `web/src/lib/athlete-search/FilterChips.svelte`, `FilterChips.spec.ts`

- [ ] Failing `SearchBox` spec: a labelled "Country" select with "Any country" first and all countries; selection reflects `params.country`; changing it navigates with `country` and clears the cursor; a hidden `country` input is preserved when another control submits the form (same pattern as the existing hidden `division`/`raceId` inputs).
- [ ] Failing `FilterChips` spec: selected "Country" chip with flag and code appears when active and its link removes only `country`; "Clear filters" clears country too.
- [ ] Implement; expect PASS.

### Task 17: Public profile header

**Files:**
- Modify: `web/src/lib/athletes/athlete-profile-api.ts` (+ spec): `AthleteProfile.country: string | null`, guard accepts null or string
- Modify: `web/src/lib/athletes/profile-loader.ts` (+ spec): pass through
- Modify: `web/src/lib/athletes/ProfileHeader.svelte` (+ spec): optional `country` prop, renders `CountryFlag` under the "Hyrox athlete" eyebrow
- Modify: `web/src/routes/athletes/[athleteId]/+page.svelte` (+ `athlete-page.spec.ts`): pass `data.country`

- [ ] Failing specs for each file (with and without country). Implement; expect PASS.
- [ ] Run `cd web && npx vitest run src/lib/athlete-search src/lib/athletes src/routes/athletes`, `npm run verify:fast`. Stage.
- [ ] Manual check by the builder against a seeded DB: `/athletes?country=ES` at 360 px and 1024 px, an opted-out athlete never shows a flag, profile header with and without country.
- [ ] Commit (once approved): `feat(web): add country filter and flag to athlete search`.

---

## Self-review notes

- Spec coverage: D1 (Task 1), D2/D3 (Tasks 2-3), D4 (Tasks 7-10), D5 (Task 1, Task 6 int), D6/D7 (Tasks 4-6), D8 (Tasks 8-9), D9 (Tasks 7-9), D10 (Task 10), D11 (spec invariant only, no code), D12 (Tasks 14, 16), D13 (Task 15, 17), D14 (Tasks 12-13), D15 (nothing to build), D16 (constraint), D17 (copy in Task 12).
- Known cross-slice overlap: `country-options.ts` and `CountryFlag` use it; whichever web slice lands second reuses the file. Called out in Tasks 12 and 15.
- Risk to watch while building B2: all three raw-sort SQL paths and the Prisma path must carry the same predicate; the int matrix across five sorts is the guard.

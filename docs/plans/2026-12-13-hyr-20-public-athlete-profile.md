# HYR-20 Public Athlete Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unauthenticated `GET /public/athletes/:athleteId` returning display name, trust band, lifetime sponsorship total and verified race history with results, plus a web page `/athletes/[athleteId]`.

**Architecture:** New module `src/public-athletes/` (db, service, controller, no usecase). Shared "public entry" predicate extracted from `public-results.db.ts`. Trust composed via `TrustScoreService` (newly exported). Web: SSR page, public API client, three small components.

**Tech Stack:** NestJS 12, ESM (`.js`-less relative imports as in neighbours; follow each file's neighbours), Vitest, Prisma 6, SvelteKit with Vitest component specs. No new dependencies, so no version pins.

**Spec:** `docs/specs/2026-12-13-hyr-20-public-athlete-profile-design.md`. Assumes every decision in spec section 3. If one changes (especially D2, D3, D7), stop and re-plan the affected slice.

## Proposed ticket split (stacked PRs, one commit each)

Total about 1,550 lines with tests and docs, over the ~800 cap, so it is split. One layer and one actor per slice.

| Slice | Content | Actor | Layer | Est. lines | Depends on |
|---|---|---|---|---|---|
| S0 | docs: this spec and plan | none | docs | ~480 | none |
| B1 | extract shared public-entry predicate; `PublicAthletesDb`, `PublicAthletesService`, response types; db unit + int spec, service spec | public | backend | ~520 | S0 |
| B2 | `PublicAthletesController`, DTO reuse, module wiring, `TrustModule` export, `AppModule` import, contract spec | public | backend | ~200 | B1 |
| W1 | profile api client, loader, formatters, 3 components, route, `/account/profile` link, specs | public + athlete link | web | ~520 | S0 (contract in spec section 4); merges after B2 |

W1 can be built in parallel with B1/B2 against the spec section 4 contract (fake fetch in specs). Deploy backend first. Follow-ups (spec section 9) are separate Linear tickets, not slices. If W1 passes ~700 lines, cut the `/account/profile` link and the `entriesTruncated` note into a tiny W2.

## Global Constraints

- Repo style: explicit return types; no single-letter variables; braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: service never imports Prisma (`npm run lint:arch` enforces, also blocks importing `src/prisma/`). Brand casts only in `*.db.ts`.
- Errors: snake_case codes (`athlete_not_found`), readable detail via class `Logger` `warn` at the throw site.
- Tests: nested `describe('when ...')`, `it` titles state only the outcome, shared setup in the describe's `beforeEach`.
- Commits: Conventional Commits (`feat(public-athletes): ...`, `docs(public-athletes): ...`). Branch for HYR-20 slices: `hyr-20`, `hyr-20-b`, `hyr-20-c` (zero-padded style; rename before opening the PR, never after).
- Before each commit: stage and stop for `/crit` review per user workflow. Move Linear HYR-20 to In Progress at start, In Review only when staged.
- Run per slice: `npm run lint`, `npm run lint:arch`, `npm test`, `npm run typecheck` (check exact script names in `package.json`); web slice also the web workspace test and `svelte-check`.

---

## Slice S0: docs

- [ ] Stage the spec and this plan only. Commit message: `docs(public-athletes): add HYR-20 public athlete profile spec and plan`.

---

## Slice B1: data and service layer

Files:
- Create `src/public-results/public-entry-where.ts` (shared predicate).
- Modify `src/public-results/public-results.db.ts` (import the shared predicate, no behaviour change).
- Create `src/public-athletes/public-athletes.db.ts`, `public-athletes.service.ts`, `dto/public-athlete-profile-response.ts`.
- Tests: `src/public-results/public-entry-where.spec.ts`, `src/public-athletes/public-athletes.db.spec.ts`, `public-athletes.db.int.spec.ts`, `public-athletes.service.spec.ts`.

### Task B1.1: extract the shared predicate (refactor, tests stay green)

- [ ] Read `publicEntryWhere` in `public-results.db.ts`. Move the two reusable pieces into `public-entry-where.ts`: `PUBLIC_ENTRY_BASE` (`verificationStatus: 'VERIFIED'`, `athlete: { isBanned: false }`) and `PUBLIC_RESULT_STATUSES` (`['PENDING', 'VERIFIED']`). Keep `publicEntryWhere(scope)` in the db file, now composed from them, so the leaderboard queries are unchanged.
- [ ] Add a tiny spec asserting the constants (guards against someone widening visibility, e.g. adding `REJECTED`).
- [ ] Run the existing `public-results` specs, including `public-results.db.spec.ts`; they must pass unchanged. Commit-staged check: the diff of `public-results.db.ts` must be import and composition only.

### Task B1.2: response types

- [ ] `dto/public-athlete-profile-response.ts`: types `PublicAthleteProfile` (`displayName: string`, `trust: PublicAthleteTrust`, `lifetimeSponsorshipCents: Cents`, `entriesTruncated: boolean`, `entries: PublicProfileEntry[]`) and `PublicProfileEntry` (`raceId: RaceId`, `raceName`, `location`, `date: Date`, `timezone`, `division: RaceDivisionCode`, `result: { finishTimeSeconds: Seconds; verified: boolean } | null`). Reuse `PublicAthleteTrust` from `src/trust/dto/public-athlete-trust-response.ts`.

### Task B1.3: db, tests first

Method: `findProfile(athleteId: AthleteId, entryLimit: number): Promise<ProfileRecord | null>` where `ProfileRecord = { name: string; lifetimeSponsorshipCents: Cents; entries: ProfileEntryRecord[] }`.

- [ ] Write `public-athletes.db.spec.ts` (prisma `mockDeep`), cases:
  - `describe('when the athlete does not exist')` returns `null`.
  - `describe('when the athlete is banned')` returns `null` and does not query entries.
  - `describe('when the athlete is public')`: queries entries with `athleteId`, `verificationStatus: 'VERIFIED'`, `orderBy [{ race: { date: 'desc' } }, { id: 'desc' }]`, `take: entryLimit`; selects only race name/location/date/timezone, division, and `raceResult` `{ status, finishTimeSeconds }`; maps `REJECTED` result to `null`, `PENDING` to `verified: false`, `VERIFIED` to `verified: true`; brands ids/seconds/cents.
- [ ] Implement `PublicAthletesDb` (`@Injectable`, `private readonly prisma: PrismaService`). Use `PUBLIC_RESULT_STATUSES` to decide the mapped result (no `raceResult.is` filter on the entry, so entries without a result still appear). Never select email, bib, proof, document fields.
- [ ] Write `public-athletes.db.int.spec.ts` following `trust-signals.db.int.spec.ts` (same env gate, fixtures helper): banned athlete returns null; entries of other athletes absent; PENDING bib entry absent; REJECTED result yields `result: null`; entry without result present; ordering newest first; limit honoured.

### Task B1.4: service, tests first

Method: `getProfile(athleteId: AthleteId): Promise<PublicAthleteProfile>`. Constants: `ENTRY_LIMIT = 50` (service asks the db for `ENTRY_LIMIT + 1`).

- [ ] Write `public-athletes.service.spec.ts` (mock `PublicAthletesDb` and `TrustScoreService`):
  - `when the db returns null`: throws `NotFoundError('athlete_not_found')`; trust service not called.
  - `when the athlete has no verified entries`: throws the same error (spec D2).
  - `when the athlete has fewer than 51 entries`: `entriesTruncated` false, all returned.
  - `when the athlete has 51 entries`: returns 50, `entriesTruncated` true.
  - `when the athlete is public`: `displayName` is masked ("Sam Kowalski" becomes "Sam K."), trust is `{score, band}` from the trust service, `lifetimeSponsorshipCents` passed through.
- [ ] Implement `PublicAthletesService` (`private readonly logger = new Logger(PublicAthletesService.name)`, `warn` with athlete id before each throw). Imports `displayName` from `../public-results/display-name`.

### Task B1.5: verify and stage

- [ ] Lint, `lint:arch`, unit tests, integration spec if a local DB is available (port 5435 is often held by another workspace; use a throwaway container on another port, see repo notes). Stage; do not commit until `/crit`.

---

## Slice B2: HTTP layer

Files:
- Create `src/public-athletes/public-athletes.controller.ts`, `public-athletes.module.ts`.
- Modify `src/trust/trust.module.ts` (add `TrustScoreService` to `exports`), `src/app.module.ts` (import `PublicAthletesModule`).
- Tests: `public-athletes.controller.spec.ts`, `public-athletes.contract.spec.ts`.

### Task B2.1: controller, tests first

- [ ] Controller spec: `@Get(':athleteId')` on `public/athletes`; params validated by the existing `AthleteIdParamsDto` (`src/trust/dto/athlete-id-params.dto.ts`; import it, do not copy); delegates to `service.getProfile(params.athleteId)`.
- [ ] Metadata assertions (as `public-results.contract.spec.ts` does with `HEADERS_METADATA`): `Cache-Control: public, max-age=60`; throttle limit 30 per 60_000 ms (read the throttler metadata keys the way `public-athlete-trust.controller.spec.ts` does); no auth guard (`GUARDS_METADATA` empty).
- [ ] Implement controller mirroring `PublicAthleteTrustController`.

### Task B2.2: contract spec (privacy gate)

- [ ] Using real service with mocked db and trust service, assert exact key sets: top-level `displayName, entriesTruncated, entries, lifetimeSponsorshipCents, trust`; entry `date, division, location, raceId, raceName, result, timezone`; result `finishTimeSeconds, verified`; trust `band, score`.
- [ ] `collectKeys` recursion plus forbidden regex `/email|bib|photo|proof|password|stripe|strike|ban|reason|isAdult|reviewed|athleteId|document/i` yields `[]`. Note `banned` would match `ban`, which is intended.
- [ ] A case with a result whose db status was `REJECTED` (already mapped to null in B1) still serializes as `result: null`.

### Task B2.3: wiring

- [ ] `PublicAthletesModule`: `imports: [TrustModule]`, controller, providers `[PublicAthletesService, PublicAthletesDb]`. Check `PrismaService` is globally provided as in `PublicResultsModule` (it lists no import), mirror that.
- [ ] Add `TrustScoreService` to `TrustModule.exports`; register module in `AppModule`.
- [ ] If an app-level e2e or module-compile spec exists (grep for `Test.createTestingModule(` with `AppModule`), run it to catch DI errors.
- [ ] Stage; stop for `/crit`. Deploy note: no migration, no env, nothing to configure.

---

## Slice W1: web page

Files (all under `web/src/`):
- `lib/athletes/athlete-profile-api.ts` (+ `.spec.ts`): `createAthleteProfileApi({ baseUrl, fetchImpl })` with `getProfile(athleteId): Promise<ApiResult<AthleteProfile>>`; types `AthleteProfile`, `ProfileEntry`; defensive shape validation like `trust-api.ts` (return `REQUEST_FAILED` shape on malformed body); URL-encode the id.
- `lib/athletes/athlete-profile-api.server.ts`: public factory using `VITE_API_BASE_URL ?? 'http://localhost:3000'`, same as `public-results-api.server.ts`.
- `lib/athletes/profile-loader.ts` (+ spec): `loadProfilePage(api, athleteId)`; 404 and 400 become `error(404, 'Not found')`, anything else `error(502, 'Profile is unavailable right now')`. Copy the `unwrap` pattern from `results-loaders.ts`; extract nothing shared unless duplication exceeds the cap.
- `lib/athletes/format-dollars.ts` (+ spec): cents to `$12,500` using `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })`; spec cases for 0, 100_000, 1_250_000, non-multiple of 100 (rounds down, document in the spec title).
- `lib/athletes/ProfileHeader.svelte`, `SponsorshipTotal.svelte`, `RaceHistoryList.svelte` (+ specs).
- `routes/athletes/[athleteId]/+page.server.ts`, `+page.svelte`.
- Modify `routes/account/profile/+page.svelte`: link to `/athletes/{session.athlete.id}` labelled "View public profile".

### Task W1.1: api client and loader (tests first)

- [ ] api spec: success maps body; 404 returns not-ok status 404; malformed body (missing `trust`, non-array `entries`) is rejected; id is URL-encoded.
- [ ] loader spec: `describe('when the api returns 404')` throws a 404 SvelteKit error; `describe('when the api is down')` 502; success returns the profile.

### Task W1.2: formatters and components (tests first)

- [ ] `format-dollars` spec then implementation.
- [ ] `SponsorshipTotal`: `describe('when the total is zero')` shows "No sponsorships yet"; otherwise "$X sponsored".
- [ ] `RaceHistoryList`: rows show race name (link to `/results/{raceId}?division={division}`), location, `formatRaceDate`, `divisionLabel`. `describe('when the result is null')`: "No result yet" for past races, "Upcoming" when `date` is in the future (inject `now` as a prop for deterministic tests). `describe('when the result is unverified')`: time plus an "Unverified" marker (text, not colour alone). `describe('when the result is verified')`: time plus "Verified". `describe('when entries are truncated')`: shows "Showing the 50 most recent races".
- [ ] `ProfileHeader`: display name as `h1`, `TrustBadge` with score and band.

### Task W1.3: route and account link

- [ ] `+page.server.ts`: `load = ({ fetch, params }) => loadProfilePage(publicApi(fetch), params.athleteId)`.
- [ ] `+page.svelte`: `<svelte:head>` with `<title>{name} on Hyrox Sponsor</title>` (match site naming in `+layout.svelte`) and `<meta name="robots" content="noindex">` (spec D10); layout style copied from `/results/[raceId]` (`main.mx-auto.max-w-3xl`, slate text, link back to `/results`).
- [ ] Account link plus a spec in the existing profile page spec if one exists; otherwise a minimal component-level assertion on the link href.
- [ ] Run web tests and `svelte-check`. Not browser-verified by the planner: the builder should open `/athletes/<id>` once against a seeded local DB (verified athlete with one verified result, one pending result, one upcoming entry, one banned athlete returning 404) and report what was seen.
- [ ] Stage; stop for `/crit`.

---

## Self-review against spec

- D1 URL: B2.1 and W1.3. D2 visibility: B1.3 (banned null), B1.4 (no entries 404). D3 name: B1.4. D4 whitelist: B2.2 contract gate. D5 entries: B1.3/B1.4. D7 total: W1.2. D8 trust: B1.4 and B2.3 export. D9 cache/throttle: B2.1. D10 noindex: W1.3. D11 shared predicate: B1.1 (note: the base rule only, since profile entries may lack results). D12 link: W1.3. D13/D14: no usecase, brands in db.
- Known gap: `athlete_not_found` for a user that exists but has no verified entries is intentionally indistinguishable from a missing athlete (D2).
- Open questions Q1 to Q6 in the spec are not blockers: each has a default baked into these tasks. Q1 and Q3 would change B1.4 and W1.3 respectively if overturned.

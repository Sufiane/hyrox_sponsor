# HYR-126 Ship the 3D body map: implementation plan

Spec: `docs/specs/2026-12-26-hyr-126-ship-3d-body-map-design.md`. Follow global conventions (explicit return types,
no single-letter names, braces + blank lines, snake_case error codes, nested `describe` per condition, exact-pinned
deps, no barrel files, no comments unless a non-obvious why). Conventional commits per slice. Stage and stop for
`/crit` before committing.

## Proposed ticket split (hard cap ~800 lines/PR)

| Ticket | Layer / actor | Scope | Depends on | Est. added | Est. removed |
|---|---|---|---|---|---|
| T1 backend-public-zones | backend / public | `zones` on `GET /public/athletes/:id` | none | ~430 | ~10 |
| T2 spotlight-held-and-bindable | web / shared component | `held` state, bindable `selected`, scene/fallback | none (shape fixed by spec) | ~260 | ~5 |
| T3 profile-wire-zones | web / public | validators, fixtures, `SponsorCta` switcher, page, `/dev/body-zones` | T1 shape, T2 | ~420 | ~40 |
| T4 floor-price-route | web / athlete | `/account/floor-prices`, home link, delete flat map | T2 | ~230 | ~800 (deletes) |

T1 and T2 run in parallel. T3 after both (needs T2 component; T1 only for real API, fixtures cover until merged). T4
after T2, parallel with T3. No schema change, no migration. Each slice stays under the cap on added lines; T4's deletions
are mechanical (delete only, review is quick). Follow-up tickets (not in this plan): price/bid display (HYR-92),
price labels on the 3D picker, "unlisted" zone state.

Verification commands per slice: root `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:arch`;
web `npm test --workspace web`, `npm run check --workspace web`; T1 also `npm run test:integration`.

---

## T1 Backend (src/public-athletes)

Files: create `src/public-athletes/zone-state.ts`, `zone-state.spec.ts`; modify `dto/public-athlete-profile-response.ts`,
`public-athletes.db.ts` (+ `.spec.ts`, `.int.spec.ts`), `public-athletes.service.ts` (+ spec), `public-athletes.contract.spec.ts`,
`README.md` (route table row).

- [ ] **T1.0 Verify assumption.** Read settle/close usecases and `place-bid` to confirm `currentLeadingBidId` stays set
  after close and which outcome a freshly closed winner has (expected `PENDING` until settlement). If not, adjust the
  `held` rule in `zone-state.ts` and the spec table before coding.
- [ ] **T1.1 DTO types.** Add `PublicZoneState = 'available' | 'held' | 'sponsored'`,
  `PublicProfileZone = { zone: BodyZoneValue; state: PublicZoneState }`, and `zones: PublicProfileZone[] | null` on
  `PublicProfileEntry`.
- [ ] **T1.2 Failing test: `zone-state.spec.ts`.** Table-driven, nested `describe` per status: SCHEDULED -> available;
  OPEN without leader -> available, with leader -> held; CLOSED with each of the 11 `AuctionOutcome` values, with and
  without leader, per the spec table (sponsored: AWAITING_PROOF, PROOF_APPROVED, COMPLETED, DISPUTED; held:
  PENDING/PAYMENT_PENDING/PAYMENT_ACTION_REQUIRED with leader; available: NO_SALE, REFUNDED, FORFEITED_FEE,
  PAYMENT_FAILED, and PENDING without leader). Also `buildZones`: missing rows -> available, order = `ZONE_ORDER`,
  always nine items, duplicate zone rows impossible (unique) so no dedupe test.
- [ ] **T1.3 Implement `zone-state.ts`.** Pure functions `zoneStateOf(row)` and `buildZones(rows)`; outcome mapping is a
  `Record<AuctionOutcome-literal, ...>` typed object so a new outcome breaks compilation. No Prisma import (use string
  literal unions; the db file converts).
- [ ] **T1.4 Failing db spec.** `findProfile(id, limit, now)`: (a) one upcoming entry -> second query
  `auction.findMany` with `where.raceEntryId.in` = upcoming entry ids and a `select` limited to
  `raceEntryId, zone, status, outcome, currentLeadingBidId`; (b) no upcoming entries -> `auction.findMany` not called;
  (c) record carries `raceEntryId` and `auctions` per entry (leader mapped to boolean `hasLeader`, past entries get
  `auctions: null`); (d) existing null/banned/country tests still pass with the new `now` argument. Do not select
  bidder or amount columns (assert the exact `select`).
- [ ] **T1.5 Implement db change.** Add `id` and `race.date` handling for upcoming detection, the second query, raw rows
  returned; keep only db-layer code importing Prisma. No domain throws.
- [ ] **T1.6 Failing service spec.** Nested describes: when entry is upcoming -> nine ordered zones, public entry has no
  `raceEntryId`/`auctions` keys; when entry is past -> `zones` null; when an upcoming entry has no auction rows -> nine
  `available`; `now` is passed to the db (inject a clock the way sibling services do, grep `Clock` / `new Date` pattern
  in `src/public-results` and follow it); existing not-found/truncation behavior unchanged.
- [ ] **T1.7 Implement service mapping.** Strip internals, call `buildZones`.
- [ ] **T1.8 Contract spec.** Extend `public-athletes.contract.spec.ts`: serialized profile for a mixed fixture contains
  `zones` with only keys `zone`/`state`; run the existing forbidden-key regex plus explicit absence of
  `amount|bid|floor|bidder|auction|raceEntry` keys anywhere; states are in the allowed set.
- [ ] **T1.9 Integration spec.** `public-athletes.db.int.spec.ts`: seed upcoming entry with auctions SCHEDULED, OPEN+leader,
  CLOSED+WON(AWAITING_PROOF), CLOSED NO_SALE; assert raw rows and that a past entry yields `auctions: null`.
- [ ] **T1.10 README.** Document the `zones` field and `null` semantics on the `GET /public/athletes/:athleteId` row.
- [ ] **T1.11 Verify** root test, lint, typecheck, lint:arch, integration. Stage; stop for `/crit`.

## T2 Spotlight component (web/src/lib/body-zones)

Files: modify `zone-data.ts`(+spec), `spotlight-scene.ts`, `BodyZoneSvgFallback.svelte`, `BodyZoneSpotlight.svelte`
(+spec).

- [ ] **T2.1 Failing `zone-data.spec.ts`.** `zoneStatusText`: held -> "Leading bid held", plus accessible name for held
  zone; `spotlightZonesFromProfile` adapter maps `{zone,state}[]` to `SpotlightZone[]` with `sponsorName: null`;
  `normalizeZones` still fills missing with available.
- [ ] **T2.2 Implement** `ZoneAvailability` adds `'held'`, text, adapter (adapter takes a structural
  `{ zone, state }` type so it does not import the profile API module).
- [ ] **T2.3 Failing component specs** (existing mocks of `capability.ts` and `spotlight-scene.ts`): (a) when `selected`
  is bound, clicking a zone list button updates the parent's value and `scene.setSelected` is called; (b) when the parent
  changes `selected`, status line and `setSelected` follow; (c) `onselect` receives the zone, and `null` on toggle off;
  (d) when unbound, behavior identical to today (existing tests unchanged); (e) switching Front/Back clears selection
  and notifies; (f) `held` zone renders an accessible name containing "Leading bid held" in the list and passes `held`
  to `scene.setZones`; (g) SVG phase: held region gets the held fill.
- [ ] **T2.4 Implement** `selected = $bindable(null)` + `onselect`; replace internal state; keep `toggleZone`/`showView`
  logic. SVG fallback `fillFor`: held -> amber constant. Scene `updateZoneGlow`: held -> amber color, steady 0.55
  intensity, no label; one `HELD_GLOW` constant beside `AVAILABLE_GLOW`.
- [ ] **T2.5 Verify** web tests and `check`. Manual: `/dev/body-zones` (T3 adds the held demo; until then temporarily
  inspect via a local edit not committed). Screenshot into PR. Stage; stop for `/crit`.

## T3 Profile wiring (web)

Files: modify `athlete-profile-api.ts`(+spec), `SponsorCta.svelte`(+spec), `routes/athletes/[athleteId]/+page.svelte`
(+`athlete-page.spec.ts`), `routes/dev/body-zones/+page.svelte`; create `profile-fixtures.ts`.

- [ ] **T3.1 Failing validator specs.** `ProfileEntry.zones`: accepts `null`; accepts nine valid items; rejects
  eight/ten items, unknown zone, unknown state, missing `zones` key (strict) with `REQUEST_FAILED`.
- [ ] **T3.2 Implement** `ProfileZone`, `ZONE_STATES`, validator using `BODY_ZONES` from `@hyrox-sponsor/shared/body-zone`.
- [ ] **T3.3 Fixtures.** `profile-fixtures.ts`: `fixtureZones(overrides)`, `fixtureEntry(overrides)`, `fixtureProfile(...)`
  (two upcoming races with different mixes, one past). Update existing specs that build `ProfileEntry` to the new
  required field.
- [ ] **T3.4 Failing `SponsorCta.spec.ts`** (spotlight mocked to a stub exposing the `zones` prop): when no upcoming
  races -> "Browse all races", all-available zones, no switcher; when one race -> no switcher, link
  `/results/<id>?division=...`, zones passed; when several -> switcher buttons with `aria-pressed`, default is the
  earliest, clicking another updates link, label and zones; races sorted ascending regardless of input order;
  switcher group has an accessible name.
- [ ] **T3.5 Implement** `SponsorCta` props `upcoming: UpcomingRace[]` (derive type in `SponsorCta` from `ProfileEntry`
  where `zones` is non-null). Selected race state defaults to first; reset if the list changes.
- [ ] **T3.6 Page.** Replace `nearestUpcoming`/`Date.now()` with `entries.filter((entry) => entry.zones != null)`;
  update `athlete-page.spec.ts` (page with upcoming entries shows switcher/zones, page without shows browse CTA).
- [ ] **T3.7 `/dev/body-zones`.** Drive from `fixtureProfile` with the same `SponsorCta`-style switcher or a simple
  state picker so all three states are visible; keep the `dev` guard.
- [ ] **T3.8 Mock API (manual, not committed).** Edit
  `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/mock-api/server.mjs`: in
  `profile(athlete)` add `zones` per the spec (nine entries for future-dated entries, `null` for past), one athlete with
  two upcoming races and mixed states, one with none. Never `git add` it. Run web against it and screenshot.
- [ ] **T3.9 Verify** web tests, `check`; Chromium screenshot of switcher + three states for the PR. Stage; stop for
  `/crit`.

## T4 Floor-price setup route (web)

Files: create `routes/account/floor-prices/+page.svelte`, `floor-prices-page.spec.ts`; modify `routes/+page.svelte`,
`floor-price-state.ts`(+spec), `auth/AuthGate.spec.ts`, `auth/safe-next.spec.ts`; delete `routes/dev/body-map/`,
`lib/body-map/` (4 files), and `zoneStatesFromPrices` + its tests.

- [ ] **T4.1 Failing page spec** (WebGL mocked as in T2, api via mocked fetch): when unauthenticated -> AuthGate
  redirect; when authenticated -> prices load, selecting a zone through the list enables the panel; saving calls the
  API and updates the saved value; when load fails -> alert text; zone picker uses `BodyZoneSpotlight` (assert
  `data-testid="body-zone-spotlight"`), not the old map.
- [ ] **T4.2 Implement page** by moving `/dev/body-map/+page.svelte` logic: swap `BodyMap` for
  `BodyZoneSpotlight bind:selected`; account chrome (`<title>`, Home link, eyebrow, `PAGE_TITLE_CLASS`) like payouts;
  explanatory line that floors apply to new auctions. Layout: picker left, panel right on `md`.
- [ ] **T4.3 Home link.** `routes/+page.svelte`: "Floor prices" -> `/account/floor-prices`; update its spec if any.
- [ ] **T4.4 Sample-path specs.** Replace `/dev/body-map` with `/account/floor-prices` in `AuthGate.spec.ts` and
  `safe-next.spec.ts`; check `safe-next` still allows the path.
- [ ] **T4.5 Delete dead code.** `routes/dev/body-map/`, `lib/body-map/*`, `zoneStatesFromPrices`, its spec and the
  `ZoneStates` import. `rg "body-map/|BodyMap\\b|zoneStatesFromPrices"` must return only the shared geometry module and
  historical docs.
- [ ] **T4.6 Verify** web tests, `check`, lint (unused exports). Screenshot. Stage; stop for `/crit`.

## Parallelism summary

Backend (T1) and frontend component work (T2, T4) are independent; T3 consumes both. Dispatch `backend-builder` on T1
and `frontend-builder` on T2 in parallel; T3 and T4 then in parallel. The response shape is frozen in the spec, so T3
can be built against fixtures before T1 merges.

# HYR-18 Trust Score Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drop the dead persisted trust-score schema, compute an athlete's trust score (0-100) on read, expose the full breakdown to the athlete and a minimal score and band publicly, and show it on a web profile page.

**Architecture:** Pure formula in `src/trust/trust-score-policy.ts`; one db file `trust-signals.db.ts` (four counts plus the ban flag); a thin service; a JWT-guarded self controller and an unauthenticated public controller. Web: API client, labels, `TrustBadge`, panel, `/account/profile` page. Nothing is persisted (spec D1); the dead column and table are removed (spec D8).

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), SvelteKit with Vitest component specs. No new dependencies, so no version pins to add.

**Spec:** `docs/specs/2026-12-13-hyr-18-trust-score-design.md` (revision 2). Assumes every decision in spec section 9. If one changes, stop and re-plan the affected slice.

## Proposed ticket split (stacked PRs, one commit each)

Total about 1,650 lines with tests and docs, over the ~800 cap, so it is split. One layer and one actor per slice.

| Slice | Content | Actor | Layer | Est. lines | Depends on |
|---|---|---|---|---|---|
| S0 | docs: this spec and plan | none | docs | ~450 | none |
| S1a | drop `athletes.trust_score` and `trust_score_events`; remove `TrustScoreEventDb`, `getScoreHistory`, test cleanup lines and fixtures; drift check | none | schema | ~150 changed (mostly deletions) | S0 |
| S1 | policy, signals db, service, self endpoint `GET /athletes/me/trust`, module wiring, specs | athlete | backend | ~620 | S1a |
| S1b | public endpoint `GET /public/athletes/:athleteId/trust`, service method, throttle and cache, specs | public | backend | ~180 | S1 |
| S2 | trust api client (self), labels, `TrustBadge`, panel, `/account/profile` page, home link, specs | athlete | web | ~400 | S1 (contract) |

S1a goes first so S1 and S1b do not conflict with it on `trust.module.ts`, `trust.service.ts` and `schema.prisma`. S2 can be built in parallel with S1 against the contract in spec D4 (mock the API in specs) and merges after S1. S2 has no dependency on S1b. S2 is at the ~400 budget; if it grows past that, cut `/account/profile` name and email display first, then split `TrustBadge` into its own slice. Follow-ups (spec section 8) are separate Linear tickets, not part of any slice.

## Global Constraints

- Repo style: explicit return types; no single-letter variables; braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: services never import Prisma (`npm run lint:arch` enforces). Brand casts only in `*.db.ts`. Errors are snake_case codes; log the readable detail with the class `Logger` at the throw site (`warn` for not found).
- Tests: nested `describe('when ...')`, `it` titles state only the outcome, shared setup in the describe's `beforeEach`.
- Conventional commits, one commit per slice, for example `chore(trust): drop unused trust score schema` (S1a), `feat(trust): compute trust score on read` (S1), `feat(trust): public trust score endpoint` (S1b), `feat(web): show trust score on profile page` (S2). Stage and stop; do not commit before the user runs `/crit`.
- Branch naming: `hyr-18` for S1a, stacked `hyr-18-b`, `hyr-18-c`, `hyr-18-d`; rename before opening a PR.
- Commands from the worktree root. Unit: `npx vitest run <path>`. Integration: `npm run test:integration`. Final gate per slice: `npm run verify`.
- Throwaway Postgres: never the shared dev database; port 5435 clashes locally, use a free port such as 5499.
- Dependencies: none added.

---

## Slice S1a: drop dead trust-score schema

Files:
- Create: `prisma/migrations/<timestamp after 20261213090000>_drop_trust_score_schema/migration.sql`
- Modify: `prisma/schema.prisma`
- Delete: `src/trust/trust-score-event.db.ts`
- Modify: `src/trust/trust.service.ts`, `src/trust/trust.service.spec.ts`, `src/trust/trust.module.ts`
- Modify: `src/job-health/job-health.db.int.spec.ts` (remove `trustScoreEvent.deleteMany()`), `src/auctions/usecases/expire-proofs/expire-proofs.usecase.db.int.spec.ts` (same)
- Modify: `src/athletes/public-athlete.spec.ts`, `src/auth/auth.service.spec.ts` (remove `trustScore: 50` fixture lines)
- Modify: `docs/runbooks/strikes-and-bans.md` or a new short section in an existing runbook (pre-deploy checks)

### Task S1a.1: read-site audit

- [ ] Re-run `grep -rn "trustScore\|TrustScoreEvent\|trust_score\|trustScoreEvent" src prisma web shared` (exclude `src/common/trust-score*`, which stays: the brand is used by S1). Confirm the only hits are the files listed above plus the two migrations that created the objects. Check `package.json` scripts and any `prisma/seed*` for references (none found at design time). If anything else reads these, stop and re-plan.

### Task S1a.2: remove code and test references

- [ ] Delete `trust-score-event.db.ts`. In `trust.service.ts` remove the `TrustScoreEventDb` constructor param, import, the `TrustScoreEventRecord` type and `getScoreHistory`. In `trust.service.spec.ts` remove the provider, mock and the `getScoreHistory` describe. In `trust.module.ts` remove the provider.
- [ ] Remove the two `trustScoreEvent.deleteMany()` lines and the two `trustScore: 50` fixture lines.
- [ ] Run `npm run typecheck` and the unit suites for `src/trust`, `src/athletes`, `src/auth`. Expect typecheck to fail only until the Prisma client is regenerated in the next task.

### Task S1a.3: schema and migration

- [ ] Edit `schema.prisma` by hand (do not run `prisma format`, it reformats unrelated models): remove `trustScore` and `trustScoreEvents` from `Athlete` and the whole `TrustScoreEvent` model; re-align the remaining `Athlete` columns only if needed.
- [ ] Write the migration SQL: a guard `DO $$ BEGIN IF EXISTS (SELECT 1 FROM trust_score_events) THEN RAISE EXCEPTION 'trust_score_events not empty'; END IF; END $$;`, then `DROP TABLE "trust_score_events";` then `ALTER TABLE "athletes" DROP COLUMN "trust_score";`. The index and foreign key go with the table.
- [ ] `npx prisma generate`, then `npm run typecheck`, unit suites and `npm run test:integration` pass.

### Task S1a.4: drift check and runbook

- [ ] Start a throwaway Postgres 16 on a free port (not 5435). `prisma migrate deploy` against it, then `npx prisma migrate diff --from-url <throwaway url> --to-schema-datamodel prisma/schema.prisma --exit-code` must exit 0. Also verify the guard: on a second throwaway database stop after the previous migration, insert one `trust_score_events` row (with its athlete), run the new migration, and confirm it aborts; record both results in the PR description.
- [ ] Add the pre-deploy queries to the runbook: `SELECT count(*) FROM trust_score_events;` must be 0 and `SELECT count(*) FROM athletes WHERE trust_score <> 50;` must be 0. State plainly that the migration is destructive and not reversible for data.
- [ ] `npm run verify` passes. Stage, tell the user to run `/crit`, do not commit.

---

## Slice S1: compute and self endpoint

Files:
- Create: `src/trust/trust-score-policy.ts`, `src/trust/trust-score-policy.spec.ts`
- Create: `src/trust/trust-signals.db.ts`, `src/trust/trust-signals.db.spec.ts`, `src/trust/trust-signals.db.int.spec.ts`
- Create: `src/trust/trust-score.service.ts`, `src/trust/trust-score.service.spec.ts`
- Create: `src/trust/athlete-trust.controller.ts`, `src/trust/athlete-trust.controller.spec.ts`
- Create: `src/trust/dto/athlete-trust-response.ts`
- Modify: `src/trust/trust.module.ts`

### Task S1.1: pure policy (TDD)

- [ ] Write failing `trust-score-policy.spec.ts`. Types: `TrustSignals { isBanned, verifiedEntries, verifiedResults, completedSponsorships, activeStrikes }`. Cases, each under a `when ...` describe: no signals gives 50 with all factor points 0; entries cap (3 and 4 entries both +15); results cap (2 and 3 both +10); sponsorships cap (5 and 6 both +25); all caps reached gives exactly 100; one strike gives 30 from base; three strikes from base clamps to 0; strikes with all positives (100 - 40 = 60); banned forces 0 whatever the other signals; factor points plus `baseScore` equal `score` whenever no clamp or ban applied. `bandFor` boundaries: 0, 24 low; 25, 59 building; 60, 84 good; 85, 100 excellent.
- [ ] Run, confirm fail.
- [ ] Implement constants `TRUST_BASE_SCORE = 50`, per-signal points and caps, `STRIKE_PENALTY = 20`, band thresholds; `computeTrustScore(signals): TrustScoreBreakdown` returning `{ score: TrustScore, baseScore: number, factors: TrustFactor[] }` with factor codes `verified_entries`, `verified_results`, `completed_sponsorships`, `active_strikes` in that order (strike points negative); clamp then brand via `trustScore()`; `bandFor(score: TrustScore): TrustBand` with `type TrustBand = 'low' | 'building' | 'good' | 'excellent'`.
- [ ] Run specs, pass.

### Task S1.2: signals db

- [ ] Write failing `trust-signals.db.spec.ts` (Prisma mocked with `mockDeep`, as `strike.db.spec.ts`): `loadSignals` returns `null` when `athlete.findUnique` returns null and issues no counts; when found, returns the five signals; asserts the where clauses: `raceEntry.count` `{ athleteId, verificationStatus: 'VERIFIED' }`, `raceResult.count` `{ status: 'VERIFIED', raceEntry: { athleteId } }`, `auction.count` `{ outcome: 'COMPLETED', raceEntry: { athleteId } }`, `strike.count` `{ athleteId, ...ACTIVE_STRIKE_FILTER }`.
- [ ] Run, confirm fail. Implement `TrustSignalsDb.loadSignals(athleteId: AthleteId): Promise<TrustSignals | null>` with `Promise.all`; import `ACTIVE_STRIKE_FILTER` from `./strike.db`. Run, pass.
- [ ] Write `trust-signals.db.int.spec.ts` (pattern: `strike-recorder.db.int.spec.ts`): two athletes seeded, only the target's rows count; PENDING and REJECTED entries and results excluded; auctions in other outcomes excluded; a strike with `excludedFromCount = true` excluded; `isBanned` reflected; unknown id gives null. `npm run test:integration` passes.

### Task S1.3: service (self)

- [ ] Write failing `trust-score.service.spec.ts`: when the db returns null throws `NotFoundError('athlete_not_found')` (same class as `TrustService.listStrikes`); when signals exist `getForAthlete` returns `{ score, band, banned, baseScore, factors }` (assert one concrete example: 1 entry and 1 strike gives 35, band building).
- [ ] Run, confirm fail. Implement `TrustScoreService.getForAthlete(athleteId: AthleteId): Promise<AthleteTrust>`, logging `Athlete ${athleteId} not found when computing trust score` at warn before throwing. `AthleteTrust` lives in `src/trust/dto/athlete-trust-response.ts`. Pass.

### Task S1.4: controller and wiring

- [ ] Write failing `athlete-trust.controller.spec.ts` modelled on `connect.controller.spec.ts`: guarded by `JwtAuthGuard` (metadata check); `Cache-Control: no-store` header metadata; undefined athlete id throws `UnauthorizedException('invalid_token')`; authenticated returns the service result for the token athlete id.
- [ ] Run, confirm fail. Implement `AthleteTrustController` (`@Controller('athletes/me/trust')`, `@UseGuards(JwtAuthGuard)`, `@Get()`, `@Header('Cache-Control', 'no-store')`, `@CurrentAthleteId()`).
- [ ] Modify `trust.module.ts`: add `AuthModule` to imports, the controller, `TrustScoreService` and `TrustSignalsDb` to providers. Check `lint:arch` and that no cycle appears with `AuthModule`; `ConnectModule` is the working precedent.
- [ ] `npm run verify` and `npm run test:integration` pass. Stage, tell the user to run `/crit`, do not commit.

---

## Slice S1b: public endpoint

Files:
- Create: `src/trust/public-athlete-trust.controller.ts`, `src/trust/public-athlete-trust.controller.spec.ts`
- Create: `src/trust/dto/public-athlete-trust-response.ts`
- Modify: `src/trust/trust-score.service.ts`, `src/trust/trust-score.service.spec.ts`, `src/trust/trust.module.ts`

### Task S1b.1: service method (TDD)

- [ ] Write failing specs in `trust-score.service.spec.ts`: `getPublicForAthlete` when the athlete is unknown throws `athlete_not_found`; when known returns an object whose keys are exactly `score` and `band`; when the athlete is banned returns `{ score: 0, band: 'low' }`; when the athlete has strikes the result carries no strike count or factors.
- [ ] Run, confirm fail. Implement `getPublicForAthlete(athleteId: AthleteId): Promise<PublicAthleteTrust>` by reusing the same signals and policy (extract the shared private load-and-compute so the not-found logging lives in one place). Pass.

### Task S1b.2: controller (TDD)

- [ ] Write failing `public-athlete-trust.controller.spec.ts`: route is `public/athletes/:athleteId/trust`; no `JwtAuthGuard` in guard metadata; `Cache-Control: public, max-age=60` header metadata; throttle metadata of 30 per 60 000 ms; the handler passes `params.athleteId` to the service and returns exactly the service result; when the service carries extra fields the response still has only `score` and `band` (construct the response explicitly rather than spreading).
- [ ] Reuse `AthleteIdParamsDto` for the param; add a DTO spec case only if it has none for a malformed id.
- [ ] Run, confirm fail. Implement the controller (`@Controller('public/athletes')`, `@Get(':athleteId/trust')`, `@Header('Cache-Control', 'public, max-age=60')`, `@Throttle({ default: { limit: 30, ttl: 60_000 } })`). Register it in `trust.module.ts`. Pass.
- [ ] If the repo has a public-contract spec pattern (`public-results.contract.spec.ts`), add a small one asserting the exact response keys.
- [ ] `npm run verify` passes. Stage, tell the user to run `/crit`, do not commit.

---

## Slice S2: web

Files:
- Create: `web/src/lib/trust/trust-api.ts`, `trust-api.spec.ts`
- Create: `web/src/lib/trust/authed-trust-api.ts`
- Create: `web/src/lib/trust/trust-labels.ts`, `trust-labels.spec.ts`
- Create: `web/src/lib/trust/TrustBadge.svelte`, `TrustBadge.spec.ts`
- Create: `web/src/lib/trust/TrustScorePanel.svelte`, `TrustScorePanel.spec.ts`
- Create: `web/src/routes/account/profile/+page.svelte`
- Modify: `web/src/routes/+page.svelte` (add "Profile" link in the authenticated branch)

No client method for the public endpoint: nothing in the web app carries another athlete's id (spec D7, follow-up 1).

### Task S2.1: api client and labels (TDD)

- [ ] Write failing `trust-api.spec.ts` (pattern: `connect-api.spec.ts`): `fetchTrust` GETs `${baseUrl}/athletes/me/trust`; ok result passes through `score`, `band`, `banned`, `baseScore`, `factors`; a response with an unknown band or non-array factors maps to `REQUEST_FAILED`; non-2xx maps to `{ ok: false, status, code }` via `sendJson`.
- [ ] Write failing `trust-labels.spec.ts`: each factor code and each band has non-empty plain-language copy; unknown factor code falls back to the raw code; signed points formatter gives `+5`, `-20`, `0`.
- [ ] Run, confirm fail; implement `createTrustApi(baseUrl, authedFetch)`, `authedTrustApi()` (copy of `authedConnectApi`), `trust-labels.ts`. Pass.

### Task S2.2: components (TDD)

- [ ] Write failing `TrustBadge.spec.ts`: renders the score number and the band label as text; exposes `role="meter"` with `aria-valuenow`, `aria-valuemin` 0, `aria-valuemax` 100; props are only `score` and `band` (it must work with the public response shape).
- [ ] Write failing `TrustScorePanel.spec.ts` (pattern: `PayoutsPanel.spec.ts`): when loading shows a status message; when the API fails shows an error and a retry button that refetches; when ready shows the badge and one row per factor with its signed points; when `banned` shows the account restricted message instead of the badge.
- [ ] Run, confirm fail; implement both. `TrustScorePanel` takes `api` as a prop. Pass.

### Task S2.3: page and link

- [ ] Create `/account/profile/+page.svelte`: `AuthGate` wrapper like the payouts page, heading "Profile", name and email from `session.athlete`, then `TrustScorePanel` with `authedTrustApi()`. Add the "Profile" link on the home page; update a home-page spec if one exists.
- [ ] `npm run verify` passes (includes web typecheck and workspace tests). Stage, tell the user to run `/crit`, do not commit.

---

## Out of scope (spec section 8)

Public athlete page, gating use, decay, staff view, design review. Create these as Linear tickets after merge; they are not footnotes in any slice.

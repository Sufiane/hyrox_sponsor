# HYR-18 Trust score calculation (0-100) and profile display - Design

Date: 2026-12-13
Ticket: HYR-18 "Trust score calculation (0-100) + profile display", milestone M4 Trust and Disputes. The ticket has no description; scope comes from the title plus what HYR-17 left open (it explicitly wrote no trust-score data and named HYR-18 as the owner).
Scope: backend (drop of dead schema, score read endpoints) plus a small web profile page. No new dependency.

Revision 2: incorporates coordinator decisions (public score, weights approved, drop dead schema). Items still decided on judgment are listed in section 9.

## 1. What exists today

- `Athlete.trustScore Int @default(50)` and `TrustScoreEvent { oldValue, newValue, reason }` exist in the schema. Nothing writes either, and no production code reads `Athlete.trustScore`. The only readers of `TrustScoreEvent` are `TrustScoreEventDb.findByAthlete` and `TrustService.getScoreHistory`, which have no callers. Other references are test cleanup (`prisma.trustScoreEvent.deleteMany()` in two integration specs) and `trustScore: 50` in two unit-spec fixtures. There is no seed script.
- `src/common/trust-score.ts` already has the `TrustScore` brand and `trustScore()` constructor (integer 0-100, `trust_score_invalid`). Unused so far.
- Signals that exist in data: active strikes (HYR-17, `Strike` with `excludedFromCount`), `isBanned`, bib-verified race entries (`RaceEntry.verificationStatus = VERIFIED`), staff-verified race results (`RaceResult.status = VERIFIED`), completed sponsorships (`Auction.outcome = COMPLETED`, reached only after proof approval and payout).
- Athlete-facing API pattern: `athletes/me/<thing>` controllers guarded by `JwtAuthGuard` (`ConnectController`). Public read pattern: `public/races` (`PublicResultsController`), unauthenticated, `Cache-Control: public, max-age=60`. A global `ThrottlerGuard` (60 requests per 60 s per client) covers every route; sensitive routes override with `@Throttle`.
- Web: no profile page. Account pages live under `web/src/routes/account/{entries,payouts,proofs}`, each with an `AuthGate`, a `lib/<area>/<area>-api.ts` client over `sendJson`/`ApiResult`, and a home-page link. No existing web surface shows an athlete id publicly (public results show a display name only), so there is no natural place yet to show another athlete's score.

## 2. Goals and non-goals

Goals:

1. A pure, documented formula producing an integer 0-100 from athlete signals.
2. A self endpoint with the full breakdown and a public endpoint with the minimal score and band.
3. A web profile page showing the score and why, plus a reusable badge.
4. Remove the dead persisted-score schema, so the repo has one source of truth.

Non-goals (section 8): using the score to gate anything, time decay, bidder reputation, staff view of a score, a public athlete page.

## 3. Decisions

### D1 Compute on read, nothing persisted, dead schema dropped

The score is computed from live signals on each request by one pure function. Nothing stores it.

Alternative considered: persist and recompute on every signal event. It needs hooks inside five existing transactions owned by other tickets, a drift story when one is missed, and a backfill whenever the formula changes. The gain is a score history and a cheap indexed read, and nothing consumes either. Compute-on-read is always correct and formula changes apply retroactively. Cost: four count queries per read (one round trip via `Promise.all`).

Consequence, decided by the coordinator: this ticket drops `athletes.trust_score`, the `TrustScoreEvent` model, its `trust_score_events` table, the `Athlete.trustScoreEvents` relation, `TrustScoreEventDb`, and `TrustService.getScoreHistory`. See D8.

### D2 Formula (approved)

Event-driven signals only (no time terms), so the value changes only when the athlete's record changes.

```
score = clamp(0, 100,
    BASE 50
  + 5 * min(verifiedEntries, 3)          up to +15
  + 5 * min(verifiedResults, 2)          up to +10
  + 5 * min(completedSponsorships, 5)    up to +25
  - 20 * activeStrikes)
banned -> 0
```

Maximum is exactly 100 (50 + 15 + 10 + 25). Constants live in `src/trust/trust-score-policy.ts` as code constants, like `strike-policy.ts`; changing the policy goes through review.

Rationale:

- Start at 50, so a new athlete is neutral.
- Positive signals are verification by staff or completed deliveries, all hard to fake; each is capped so volume cannot buy a perfect score without every kind of evidence.
- A strike costs 20: one strike outweighs any single positive step, two strikes put an otherwise new athlete at 10, and the third strike bans (HYR-17) which forces 0.
- Reversed strikes stop counting automatically because the active filter is reused from `strike.db.ts`.
- Not counted: an open dispute (an allegation, as in HYR-17), a rejected proof, email verified, Connect status, money volume. Refunded disputes and missed proof deadlines are already strikes.

### D3 Bands

`low` 0-24, `building` 25-59, `good` 60-84, `excellent` 85-100. Pure function `bandFor(score)`, boundaries are policy constants beside the formula.

### D4 Self endpoint

`GET /athletes/me/trust`, `JwtAuthGuard`, `Cache-Control: no-store`. Response:

```
{
  "score": 55,
  "band": "building",
  "banned": false,
  "baseScore": 50,
  "factors": [
    { "code": "verified_entries", "count": 1, "points": 5 },
    { "code": "verified_results", "count": 0, "points": 0 },
    { "code": "completed_sponsorships", "count": 0, "points": 0 },
    { "code": "active_strikes", "count": 0, "points": 0 }
  ]
}
```

`points` is the signed contribution after caps; `baseScore` plus all `points` equals `score` before clamping and the ban override. A banned athlete gets `score: 0`, `banned: true`; in practice they cannot reach this endpoint (login and refresh refuse them) but the contract stays total. Not added to `GET /auth/me`, which runs on every session bootstrap.

### D5 Public endpoint (reverses the earlier self-only decision)

`GET /public/athletes/:athleteId/trust`. Route under `public/` to match `public/races` and to avoid any collision with `athletes/me/...`.

- Auth: none. It matches the existing public read routes, and the value is meant to be seen by bidders who are guests with no account. Putting auth in front would break the stated purpose.
- Response: exactly `{ "score": number, "band": TrustBand }`. No factors, no strike counts, no banned flag. A banned athlete is computed as score 0, band `low`, indistinguishable from a bad record, by design.
- Headers: `Cache-Control: public, max-age=60` (same as public results). A score can lag at most a minute behind a strike or a completed payout; acceptable for a display value, and anything that later gates behaviour must compute fresh through the service, not through this cached response.
- Throttling: the global limit applies, plus an explicit `@Throttle` of 30 per 60 s per client, because this route takes an id and returns data, so it is the cheapest scraping target in the API. Ids are cuids, not enumerable, so the risk is low; the explicit limit is cheap insurance.
- Errors: unknown athlete id gives 404 `athlete_not_found` (logged at the throw site with the id). A malformed id gives 400 from the existing `AthleteIdParamsDto`. No new error codes.
- Existence disclosure: the 404 vs 200 difference tells a caller holding an id whether it exists. That is acceptable because ids are unguessable and are only obtained from places that already expose the athlete. Pending (unverified-email) registrations are also athlete rows and return a score; accepted for the same reason.

### D6 Layering

No usecase layer: reads only, one pure function.

- `src/trust/trust-score-policy.ts`: constants, `computeTrustScore(signals)` returning `{ score, baseScore, factors }`, `bandFor`. Pure. Uses `trustScore()` to brand the result.
- `src/trust/trust-signals.db.ts`: the only new ORM file. `loadSignals(athleteId)` returns `{ isBanned, verifiedEntries, verifiedResults, completedSponsorships, activeStrikes } | null` via one `Promise.all` of `athlete.findUnique` plus three `count` queries, reusing `ACTIVE_STRIKE_FILTER` from `strike.db.ts`.
- `src/trust/trust-score.service.ts`: `getForAthlete(athleteId)` (full) and `getPublicForAthlete(athleteId)` (score and band only, derived from the same computation). Throws `athlete_not_found`. No Prisma import.
- `src/trust/athlete-trust.controller.ts` (self, JWT) and `src/trust/public-athlete-trust.controller.ts` (public). `TrustModule` imports `AuthModule` for the guard.

Brands: `AthleteId` on the db signature; `score` is a `TrustScore` until serialised. Counts stay plain numbers.

### D7 Web

- `TrustBadge.svelte`: small reusable component taking `score` and `band`; shows the number and band label as text (colour is secondary, not the only signal). Used on the profile page and reusable by any later surface.
- `/account/profile` (behind `AuthGate`, linked from home): name and email from the session, the badge, and the full breakdown panel from `GET /athletes/me/trust` with plain-language factor labels and signed points. Loading, error and retry states follow `PayoutsPanel`.
- The public endpoint has no web consumer in this ticket: no existing surface carries an athlete id, and a public athlete page is a new surface. Adding a client method with no caller would be dead code. Recorded as follow-up 1; the badge was built so it drops in.

Copy is placeholder quality English.

### D8 Dropping the dead schema

Destructive and irreversible for data in the dropped objects:

- `ALTER TABLE athletes DROP COLUMN trust_score`: every row holds the default 50, nothing ever wrote it, so no information is lost.
- `DROP TABLE trust_score_events` (its index and foreign key go with it): no code path inserts into it, so it is expected to be empty in every environment.

Safeguards:

1. The migration begins with a guard that aborts if the table is not empty (`DO $$ ... RAISE EXCEPTION 'trust_score_events not empty' ... $$`), so an unexpected row stops the deploy instead of being lost silently.
2. The runbook adds a pre-deploy check: `SELECT count(*) FROM trust_score_events;` must return 0, and `SELECT count(*) FROM athletes WHERE trust_score <> 50;` must return 0.
3. Read-site audit (done during design, repeat in the plan): `grep` finds readers only in `trust-score-event.db.ts`, `trust.service.ts` (+spec), `trust.module.ts`, two integration-spec cleanups, and two spec fixtures. No seed or script touches them.
4. Drift check: run `prisma migrate diff` against a throwaway Postgres, never the shared dev database. Port 5435 clashes locally, so use a free port (for example 5499). Apply all migrations to the throwaway database, then `prisma migrate diff --from-url <throwaway> --to-schema-datamodel prisma/schema.prisma --exit-code` must exit 0.

Rollback is only a forward migration that re-adds the objects empty; the data cannot come back, and none is expected to exist.

## 4. Schema changes

Drop `athletes.trust_score`, drop table `trust_score_events`, remove `trustScore` and `trustScoreEvents` from `Athlete` and the `TrustScoreEvent` model from `schema.prisma`. Hand-written migration `<timestamp>_drop_trust_score_schema` (timestamp after `20261213090000`). `prisma format` reformats unrelated models; hand-align instead.

## 5. Errors

`athlete_not_found` (404) on both endpoints. Malformed id on the public route is a 400 from the DTO. No new codes.

## 6. Testing

- Policy (pure): table of signal sets to scores; caps at 3, 2, 5; strike penalty; clamp at 0 and 100; banned forces 0; factor points sum to score when not clamped; band boundaries at 24/25, 59/60, 84/85.
- Db unit (Prisma mocked): query shapes, strike filter reuse, null for unknown athlete. Db integration (throwaway Postgres): counts only the athlete's own rows; reversed strike not counted; PENDING and REJECTED entries and results not counted; non-COMPLETED outcomes not counted.
- Service: not found; `getPublicForAthlete` returns exactly score and band; banned gives 0 and `low`.
- Controllers: self is guarded and `no-store`; public is unguarded, has the public cache header and the 30 per 60 s throttle metadata, and its response keys are exactly `score` and `band` even when the service result carries more.
- Drop slice: existing suites still pass after removal, integration specs no longer reference the removed model, drift check exits 0.
- Web: api client parsing and error mapping, badge rendering, panel states (loading, error, ready, banned), label mapping, page gating.
- Nested `describe('when ...')`, `it` titles state only the outcome.

## 7. Size and split

About 1,650 lines with tests and docs. Stacked slices, one layer and one actor each: S0 docs, S1a schema drop (backend, no actor), S1 compute plus self endpoint (athlete), S1b public endpoint (public), S2 web. Estimates and dependencies are at the top of the plan.

## 8. Follow-up tickets (not footnotes)

1. Public athlete page or other web surface showing another athlete's score, using the public endpoint and `TrustBadge`.
2. Use the score to gate or tune behaviour (bid limits, fee, payout hold). Revisit whether a persisted score or history is needed at that point.
3. Time decay or recovery for old strikes (also open in HYR-17).
4. Staff view of an athlete's score on the strikes screen.
5. Copy and design review of the profile page.

## 9. Decisions made on judgment (overrule before build)

1. Public route `GET /public/athletes/:athleteId/trust`, unauthenticated, `public, max-age=60`, explicit 30 per 60 s throttle (D5).
2. A banned athlete is shown as score 0 and band `low`, with no flag (D5, per coordinator).
3. Cache lag up to 60 s is acceptable for display; gating must not use the cached route (D5).
4. Public endpoint has no web consumer in this ticket; web gets `TrustBadge` on the profile page only (D7).
5. Migration aborts if `trust_score_events` has rows (D8 guard), plus a runbook pre-deploy check.
6. Band names and boundaries (D3); self endpoint shape and separation from `/auth/me` (D4).
7. Web page at `/account/profile` (D7). No usecase layer (D6).
8. Drop slice S1a ships first in the stack so later slices do not conflict on `trust.module.ts` and the schema.

# HYR-20 Public Athlete Profile Design

Status: draft for coordinator review. Ticket has no description; every decision below is the planner's judgment unless marked OPEN.

## 1. Goal

A public, unauthenticated page for one athlete showing their verified race history, race results, an aggregate lifetime sponsorship total and their trust band. It is the landing page sponsors and bidders reach from a link the athlete shares (HYR-22 adds the share button; this ticket only provides the page and a plain "View public profile" link for the athlete).

Out of scope: share button (HYR-22), search or directory of athletes, linking from leaderboards, per-sponsorship detail, sponsor names, profile editing, avatars or bio, SEO indexing.

## 2. Existing pieces (verified in repo)

- `PublicResultsDb.publicEntryWhere` (`src/public-results/public-results.db.ts`) is the single definition of what the public may see of an entry: bib `VERIFIED`, athlete not banned, result status in `PENDING | VERIFIED`. It is module-private today.
- `displayName()` (`src/public-results/display-name.ts`) gives "First L." and is what the leaderboard shows (HYR-21 user decision: no full names publicly).
- `TrustScoreService.getPublicForAthlete(athleteId)` returns `{score, band}`; exposed at `GET /public/athletes/:athleteId/trust` (60s cache, 30 per 60s throttle). `TrustModule` exports only `TrustService`.
- `Athlete.lifetimeSponsorshipCents` is incremented in the HYR-14 payout transaction by the gross captured amount (winning bid), atomically with the auction moving to its paid state. It is the gross sponsorship amount, not the net payout after commission.
- `toPublicAthlete` in `src/athletes/public-athlete.ts` includes `email`. It is for the logged-in athlete's own session and is NOT reused here.
- Web: `/results` and `/results/[raceId]` are SSR pages using a public fetch (`publicResultsApi`), `unwrap` mapping 404 and 400 to `error(404)`, and helpers `formatFinishTime`, `formatRaceDate`, `divisionLabel`. `TrustBadge` exists in `web/src/lib/trust`.
- No web surface currently carries another athlete's id (leaderboard rows have no ids, by HYR-21 decision).

## 3. Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | API: `GET /public/athletes/:athleteId` (new module `src/public-athletes/`). Web: `/athletes/[athleteId]`. The id is the existing cuid; no slug or handle. | Matches `/public/races/:raceId` and the existing trust route. A slug needs a uniqueness and rename policy, which is a separate feature. |
| D2 | Visible only if the athlete is not banned AND has at least one entry with bib status `VERIFIED`. Otherwise 404 `athlete_not_found`, identical for unknown id, banned and no verified history. | Anyone can sign up with any free-text name, so a profile with no verified history would be a free impersonation page. Reuses the leaderboard rule, so profile and leaderboard never disagree. Banned athletes vanish, consistent with the leaderboard and HYR-18 (banned scores 0). Single 404 shape avoids revealing ban status. |
| D3 | Name shown via existing `displayName()` ("First L."). | HYR-21 user decision: no full names publicly. Reusing it prevents a second, inconsistent rule. OPEN Q1. |
| D4 | Public fields, whitelist only: `displayName`, `trust {score, band}`, `lifetimeSponsorshipCents`, `entries[]`. Never: email, `isAdult`, `emailVerified`, athlete id echo, bib number, proof photo or link, verification documents, strike count, ban fields, Stripe fields, rejection reasons, timestamps of review. | Privacy by whitelist; contract spec asserts exact key sets and a forbidden-key regex, as `public-results.contract.spec.ts` does. |
| D5 | `entries[]` = entries with bib `VERIFIED`, newest race date first, max 50, plus `entriesTruncated: boolean`. Each: `raceId`, `raceName`, `location`, `date`, `timezone`, `division`, `result: { finishTimeSeconds, verified } | null`. Result is `null` when no result exists or its status is `REJECTED`. Upcoming races are included (web labels them from `date`). | Mirrors leaderboard tick-based display (PENDING results public but marked unverified; REJECTED never). Upcoming verified entries let a sponsor see what the athlete is racing next, which is the point of the marketplace. No pagination for MVP; 50 is a cap, not a page. |
| D6 | No rank or percentile per result in the profile. Each entry links to `/results/[raceId]?division=...` for context. | Rank needs extra count queries per row; the leaderboard already shows it. YAGNI. |
| D7 | Lifetime total: exact, returned as integer cents, rendered by web as whole US dollars with grouping (`$12,500`). When 0, web shows "No sponsorships yet" instead of "$0". Only the aggregate is public; no per-sponsorship amounts, sponsors or dates. | Rounding adds no privacy because the aggregate already hides individual amounts, and a rounded trust signal is less credible. Bids are whole dollars so cents are always 0 in practice. It is gross winning-bid amounts (HYR-14), so copy says "sponsored", not "earned". Currency assumed USD (OPEN Q4). |
| D8 | Trust: included in the profile response via `TrustScoreService.getPublicForAthlete` (export it from `TrustModule`). Web shows the band and score with `TrustBadge`. | One round trip. Reuses the public score as decided in HYR-18. Banned never reaches here (D2). The profile 404 happens before the trust call, so no extra existence leak beyond HYR-18's accepted one. |
| D9 | Cache `public, max-age=60` (same as trust and races); throttle 30 per 60 s per IP (same as trust route). Cache header also applies to the 404 (existing behaviour of public routes). Web page is SSR, no extra caching. | Consistent with neighbours. 60s lag means a newly banned athlete can stay visible up to a minute at the edge; accepted, same as HYR-21. |
| D10 | Web page sets `<meta name="robots" content="noindex">` until the ToS public-display sentence ships. | HYR-21 follow-up: ToS does not yet say results are public. HYR-23 copy is placeholder. Indexing athlete pages before consent copy is the riskiest step. OPEN Q3. |
| D11 | The "what the public may see" predicate is extracted from `public-results.db.ts` to `src/public-results/public-entry-where.ts` and shared. No behaviour change. | Prevents the profile and leaderboard predicates drifting. This is the only change to existing code. |
| D12 | Own-profile link: `/account/profile` gains a "View public profile" link using `session.athlete.id`. | Athlete otherwise has no way to discover their URL; HYR-22 then builds share UI on it. Tiny, in the web slice. |
| D13 | No usecase layer. One service method, one db method; plain service/db split. | Not complex enough (CLAUDE.md guidance). |
| D14 | Brands: `AthleteId`, `RaceId`, `Seconds` for finish time, `Cents` for lifetime total, cast only in the db file. `division` uses `RaceDivisionCode`. | Repo convention. |

## 4. API contract

`GET /public/athletes/:athleteId`

200:

```json
{
  "displayName": "Sam K.",
  "trust": { "score": 65, "band": "good" },
  "lifetimeSponsorshipCents": 1250000,
  "entriesTruncated": false,
  "entries": [
    {
      "raceId": "...",
      "raceName": "Hyrox Chicago",
      "location": "Chicago",
      "date": "2026-09-01T10:00:00.000Z",
      "timezone": "America/Chicago",
      "division": "MEN_OPEN",
      "result": { "finishTimeSeconds": 4321, "verified": true }
    }
  ]
}
```

(`result` is `null` when absent.)

404: `{ "message": "athlete_not_found" }` in the repo's domain-error shape. 400 for a malformed id param (the param DTO from the trust route is reused: `AthleteIdParamsDto`).

## 5. Architecture

Backend, new module `src/public-athletes/`:

- `public-athletes.db.ts`: the only file importing Prisma. `findProfile(athleteId)` loads the athlete (`name`, `isBanned`, `lifetimeSponsorshipCents`), returns `null` when missing or banned, otherwise `{ name, lifetimeSponsorshipCents: Cents, entries }` where entries are fetched with the shared `publicEntryWhere`-style predicate adapted for a single athlete (bib `VERIFIED`, result relation filtered to `PENDING | VERIFIED` only for the result field, not for the entry), ordered `race.date desc, id desc`, `take 51`. Brand casts here.
- `public-athletes.service.ts`: `getProfile(athleteId)`. Throws `NotFoundError('athlete_not_found')` with a warn log when the db returns null or zero entries; maps name through `displayName`; slices to 50 and sets `entriesTruncated`; calls `TrustScoreService.getPublicForAthlete`.
- `public-athletes.controller.ts`: `@Controller('public/athletes')`, `@Get(':athleteId')`, `Cache-Control`, `@Throttle`. Route order: static `:athleteId/trust` lives in another controller on a different suffix, so no conflict.
- Module imports `TrustModule` (adds `TrustScoreService` to its exports) and registers in `AppModule`.

Note on the entry predicate: `publicEntryWhere` requires a result to exist (`raceResult.is`), which is right for leaderboards but wrong here, because profile entries without a result must still show. So the shared extraction (D11) exposes the base rule (`verificationStatus: 'VERIFIED'`, `athlete.isBanned: false`) and the result-status filter separately. Slice B1 owns this.

Web:

- `web/src/lib/athletes/athlete-profile-api.ts` (+ types): public fetch client using the `sendJson` helper, validates shape defensively as `trust-api.ts` does.
- `web/src/lib/athletes/profile-loader.ts`: `unwrap` to `error(404)` / `error(502)`, like `results-loaders.ts`.
- `web/src/routes/athletes/[athleteId]/+page.server.ts` and `+page.svelte`; components `ProfileHeader`, `SponsorshipTotal`, `RaceHistoryList` in `web/src/lib/athletes/`; `format-dollars.ts`.
- Reuses `TrustBadge`, `formatFinishTime`, `formatRaceDate`, `divisionLabel`.
- `/account/profile` link (D12).

## 6. Error handling and edge cases

- Unknown id, banned, no verified entries: 404 (identical).
- Verified entry with `REJECTED` result: shown as race without a result.
- Verified entry whose race is in the future: shown; web labels "Upcoming" from `date`.
- Edited verified result goes back to `PENDING` (HYR-21): profile shows it as unverified automatically.
- Athlete banned between cache fills: up to 60s stale (D9).
- Name edge cases handled by `displayName` (single token, empty falls back to "Athlete").
- Backend 5xx from the web loader: `error(502)`.

## 7. Testing

- db unit spec (prisma mock): null for missing, null for banned, query shape, take 51, brand casts.
- db integration spec (the repo has `*.db.int.spec.ts` gated by CI env): banned excluded, REJECTED result becomes no result, unverified bib entries excluded, other athletes' entries excluded, ordering.
- service spec: nested `describe('when ...')` for no entries (404), truncation at 50 vs 51, name masking, trust composition.
- contract spec: exact key sets at every level, forbidden-key regex (`email|bib|photo|proof|password|stripe|strike|ban|reason|isAdult|reviewed`), throttle and cache metadata via Nest metadata constants.
- web: api client spec (shape validation, 404 mapping), formatter specs, component specs for upcoming/no-result/unverified/zero-total states, loader spec. Not browser-verified by the planner; builder should run the page once against a seeded DB.

## 8. OPEN questions (planner picked a default; coordinator or user can overturn)

1. Name: "First L." (default, matches HYR-21) or full name on the profile because the athlete shares it themselves?
2. Linking leaderboard rows to profiles would require exposing athlete ids publicly, which HYR-21 explicitly avoided. Default: do not link; profile reachable only by shared URL. Revisit with a ticket if wanted.
3. noindex until ToS public-display copy ships (default yes). Also, does the athlete need an opt-out or an opt-in toggle for the public profile? Default: no toggle; visibility follows verification (as for leaderboard). A lawyer-reviewed ToS sentence is still a launch prerequisite (HYR-23 follow-up).
4. Currency: assumed USD. Auction code stores cents with no currency column; confirm.
5. Show sponsorship count ("3 sponsorships") next to the total? Default no (ticket says aggregate total only); trivial to add via the existing `completedSponsorships` signal.
6. Entries cap of 50 with no cursor; fine for MVP, follow-up if an athlete passes it.

## 9. Follow-ups (separate tickets, not slices)

- Leaderboard-to-profile links (needs Q2 decision).
- Sponsorship count and per-race rank on the profile.
- Profile pagination beyond 50 entries.
- Opt-out or opt-in toggle, handle or slug URL, OG tags for share previews (HYR-22 may need OG; coordinate).
- Allow indexing after ToS copy ships.

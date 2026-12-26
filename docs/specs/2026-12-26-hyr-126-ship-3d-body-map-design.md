# Ship the 3D body map on the athlete profile and floor-price setup (HYR-126)

## Problem

`BodyZoneSpotlight` (3D, HYR-88) only ever receives hard-coded demo data (`/dev/body-zones`). On the real public
profile `SponsorCta` renders it with no zones, so every zone reads "Available" regardless of reality. The athlete's own
floor-price setup (`/dev/body-map`) still uses the old flat SVG `BodyMap`, and is only reachable through a "dev harness"
link on the home page; there is no non-dev route where an athlete can set floor prices.

## Inventory (decided per place)

| Place | Today | Decision |
|---|---|---|
| `/athletes/[athleteId]` via `SponsorCta.svelte` | `BodyZoneSpotlight`, no zones | **Feed real data** (per upcoming race) + race switcher |
| `/dev/body-zones` | `BodyZoneSpotlight` + hard-coded `DEMO_ZONES`, `dev` only | **Keep** as visual harness; add a `held` demo zone, source from shared fixtures |
| `/dev/body-map` + `floor-price/ZoneFloorPricePanel` | flat SVG `BodyMap` | **Replace** with `BodyZoneSpotlight` as picker, and **promote** to `/account/floor-prices`; delete `/dev/body-map` |
| `/` (home, authenticated nav) | link "Body map dev harness" -> `/dev/body-map` | **Replace** with "Floor prices" -> `/account/floor-prices` |
| `lib/body-map/` (`BodyMap.svelte`, `body-map-state.ts`, specs) | only used by `/dev/body-map` | **Delete** after the route moves (dead code). `shared/body-map-geometry.ts` stays: `BodyZoneSvgFallback` uses it |
| `floor-price-state.ts` `zoneStatesFromPrices` | feeds `BodyMap` badges | **Delete** (only consumer is `BodyMap`); `draftError`/`errorCopy` stay |
| `/results/[raceId]`, `/results` | no body map | **No change** (results are finished races; no zones) |
| `/account/entries`, `/account/profile`, `/account/payouts`, `/account/proofs` | no body map | **No change** |
| Auction/bid pages | none exist (no public auction endpoint, HYR-92 is Backlog) | **No change**; HYR-92 later reuses `held`/`sponsored` vocabulary |
| `SVG fallback` + keyboard zone list in `BodyZoneSpotlight` | exist | **Keep**, extend for `held` |

Docs/plans that mention the old map (`docs/plans/2026-10-08-*`, `docs/specs/2026-10-08-body-map-design.md`) are
historical and are not edited. `AuthGate.spec.ts` and `safe-next.spec.ts` use `/dev/body-map` as a sample path; update
to the new route.

## Domain facts that drive the design

- Every verified, non-banned race entry gets one `Auction` row per `BodyZone` (materialize usecase creates all nine from
  `ZoneFloorPriceService.listForAthlete`, which defaults unset zones to the platform minimum). Rows are `SCHEDULED`,
  then `OPEN` (floor snapshotted), then `CLOSED` with an `outcome`.
- `Bidder` has **no name field** (email only; `Bidder` model). The only public display-name helper is
  `displayName()` ("First L.") for **athletes**. No bidder/sponsor name is public or even stored. Therefore
  `sponsorName` cannot be exposed and is **omitted from the API** in this ticket.
- No public auction/bid endpoint exists. Bid amounts, floor prices (snapshotted at open, editable before) and bidder
  identity are all non-public today. HYR-92 (public auction list/detail, Backlog) will define the price/bidder surface.
- The public profile is cached `public, max-age=60`; zone state may be up to 60 s stale. Acceptable.

## Zone state semantics (decision)

Public `state` is derived per `(upcoming race entry, zone)` from the `Auction` row:

| State | Meaning | Auction condition |
|---|---|---|
| `sponsored` | sold, deal is live | `status=CLOSED` and `outcome` in `AWAITING_PROOF`, `PROOF_APPROVED`, `COMPLETED`, `DISPUTED` |
| `held` | a bidder holds it but it is not final | `status=OPEN` with a leading bid; or `status=CLOSED` with a leading bid and `outcome` in `PENDING`, `PAYMENT_PENDING`, `PAYMENT_ACTION_REQUIRED` |
| `available` | anything else | no row yet, `SCHEDULED`, `OPEN` without a leader, or `CLOSED` with `NO_SALE`, `REFUNDED`, `FORFEITED_FEE`, `PAYMENT_FAILED` |

Mapping uses a `Record<AuctionOutcome, ...>` so a new outcome fails compilation until classified. "Held" deliberately
leaks only "someone is leading", which HYR-92 will expose anyway (high bid). No bidder, amount or count is exposed.

## Price visibility (decision): none in v1

No amounts on the public profile. Reasons: no existing public policy for floors or bids; a floor can change until the
auction opens; "current bid" needs a policy ruling that belongs to HYR-92. Consequently `SpotlightZone` gets **no price
field** now (YAGNI); the follow-up adds one when HYR-92 lands. Floor-price setup shows the athlete's own prices in
`ZoneFloorPricePanel` beside the picker (already works).

## API shape

`GET /public/athletes/:athleteId` (existing). Each `entries[]` item gains `zones`:

```json
{
  "raceId": "race-1", "raceName": "...", "location": "...", "date": "2027-03-01T10:00:00.000Z",
  "timezone": "Europe/Paris", "division": "SINGLE_OPEN_MEN", "result": null,
  "zones": [
    { "zone": "LEFT_PEC", "state": "sponsored" },
    { "zone": "RIGHT_PEC", "state": "held" },
    { "zone": "UPPER_BACK", "state": "available" }
  ]
}
```

- `zones` is `null` for races whose `date` is not in the future (past entries), else exactly nine items in
  `ZONE_ORDER` order. `null` doubles as the "upcoming" marker for the web, so the client never calls `Date.now()` and
  cannot disagree with the server.
- `state` is `'available' | 'held' | 'sponsored'`. No ids of auctions/entries/bids/bidders, no amounts, no names.
- Additive change: old clients ignore the field. Entry limit (50) and ordering unchanged.
- HYR-92 conflict check: HYR-92 (read from the ticket description relayed to me; the Linear tool was not reachable in
  this session, so re-verify before building) wants per-auction `status`, high bid, min next bid, ends-at and
  "First L." bidder. Ours is a derived per-zone summary, no overlapping field names. The "First L." bidder style is
  **not implementable today** (no bidder name stored); flag to HYR-92 as a prerequisite (bidder display name + consent).

### Backend structure (hexagonal, existing module `src/public-athletes`)

- `public-athletes.db.ts`: `findProfile(id, entryLimit, now)`. Existing athlete + entries queries; entries also select
  `id` and `race.date`; one extra `prisma.auction.findMany({ where: { raceEntryId: { in: upcomingEntryIds } }, select:
  { raceEntryId, zone, status, outcome, currentLeadingBidId } })` only when there are upcoming entries. Returns raw
  rows; `ProfileEntryRecord` carries `raceEntryId` and `auctions: AuctionZoneRow[]` (not public). No domain throws.
- `zone-state.ts` (pure, no ORM): `zoneStateOf(row)`; `buildZones(rows)` returns the nine-item array.
- `public-athletes.service.ts`: passes `now`, maps records to `PublicProfileEntry`, dropping `raceEntryId`/raw rows.
  `zones = null` when not upcoming.
- DTO `dto/public-athlete-profile-response.ts`: `PublicZoneState`, `PublicProfileZone`, `zones` on entry.
- Types come from `@prisma/client` enums at the db boundary only; service/mapper use string-literal unions. No new brands
  (zones are a closed enum; ids stay existing `RaceId`).
- Errors unchanged (`athlete_not_found`). No new controller, no new throttle.

## Web design

- `athlete-profile-api.ts`: `ProfileEntry.zones: ProfileZone[] | null`; validator requires exactly nine items with known
  zone and state values, else the whole response is rejected (`REQUEST_FAILED`), matching today's strictness.
- `zone-data.ts`: `ZoneAvailability = 'available' | 'held' | 'sponsored'`. `zoneStatusText`: "Available", "Leading bid
  held" (held), "Sponsored" / "Sponsored by X" (name optional, kept for dev demo). `spotlightZonesFromProfile(zones)`
  adapter (profile zones -> `SpotlightZone[]`, `sponsorName: null`).
- Scene + SVG fallback: `held` renders a steady amber glow/fill (no label, no pulse competition with available);
  sponsored unchanged; selected overrides. One new color constant each. Scene is mocked in component tests; shader math
  is untouched.
- `BodyZoneSpotlight`: `selected` becomes `$bindable` (default null) plus optional `onselect(zone | null)`; behavior
  unchanged when unbound. The zone list buttons and `aria-live` status remain. Optional `statusText` is NOT added.
- `SponsorCta`: props change to `upcoming: UpcomingRace[]` (`raceId, raceName, division, date, zones`), sorted by date
  ascending. One upcoming race: as today. Several: a "Race" group of `aria-pressed` buttons (name + short date) above
  the spotlight; the CTA link and spotlight zones follow the selected race, default nearest. Zero: CTA "Browse all
  races" and a spotlight with all-available zones, caption unchanged. Caption copy updated to mention held/sponsored.
- `profile-loader.ts` unchanged (shape-agnostic); `+page.svelte` derives `upcoming` from `entries.filter(zones != null)`
  instead of `nearestUpcoming` with `Date.now()`.
- `/account/floor-prices` (new, replaces `/dev/body-map`): `AuthGate`, same load/save logic, `BodyZoneSpotlight
  bind:selected` (all zones available, no fake state) beside `ZoneFloorPricePanel`. Uses account page chrome
  (`PAGE_TITLE_CLASS`, Home link, `<title>`), like `/account/payouts`. Authenticated-only; no payout gate (athletes may
  price before connecting; auctions only open once payouts are ready, per the payouts page copy).
- Fixtures: `web/src/lib/athletes/profile-fixtures.ts` exports `fixtureProfile({ ... })`, `fixtureZones(overrides)`,
  used by component/page specs and by `/dev/body-zones` (profile-driven demo with a race switcher and all three states).

## Mock API (not committed)

`/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/mock-api/server.mjs` builds profiles
in `profile(athlete)` (route `GET /public/athletes/:id`). Update by hand, never `git add`:
- for each entry whose date is in the future add `zones` = nine `{ zone, state }` in order
  `LEFT_PEC, RIGHT_PEC, UPPER_BACK, LOWER_BACK, LEFT_ARM, RIGHT_ARM, LEFT_THIGH, RIGHT_THIGH, ASS`; for past entries
  `zones: null`;
- give at least one athlete two upcoming races with different mixes (all three states) to exercise the switcher, and one
  athlete with zero upcoming races;
- floor-price routes: ensure `GET/PUT` floor-price handlers exist (the account page needs them); otherwise copy the
  shape from `web/src/lib/floor-price/floor-price-api.ts`.
Without the update the strict validator rejects the profile (502 page). That is intended.

## Testing

- API: `zone-state.spec.ts` (every outcome x status x leader combination, table driven), db spec (extra query only for
  upcoming entries, `in` list, no query when none upcoming), service spec (nine zones ordered, missing rows available,
  `null` for past, raw ids stripped), contract spec (no forbidden keys, no amounts/bidder/auction ids, enums only),
  int spec (real Prisma rows: scheduled / open+leader / closed won / no-sale).
- Web unit: validators (accept/reject), `zone-data` (held text, adapter), fixtures.
- Web component (WebGL mocked via existing `capability.ts` and `spotlight-scene.ts` mocks): bindable selection,
  `onselect`, `held` forwarded to scene + fallback fill; `SponsorCta` switcher (default nearest, switching updates link
  and zones passed to scene, zero/one race); `/account/floor-prices` page (select zone enables panel, save flow, auth
  gate); home link.
- Not tested in unit: real shader visuals. Manual check via `/dev/body-zones` and Chromium screenshot in the PR.

## Out of scope / follow-up tickets

- Price/bid/bidder display on the public profile (HYR-92 + a bidder display-name decision).
- Floor price shown as labels on the 3D model in the setup picker.
- Per-zone "unlisted" state (athlete not yet payout-ready, so auctions will not open) if product wants it visible.
- Cleanup of historical docs mentioning the flat map.

## Decisions taken without asking (flag for owner)

1. `held` = leading bid or unsettled payment, not "athlete reserved". 2. No prices/sponsor names in v1.
3. Floor-price setup becomes a real route `/account/floor-prices`; `/dev/body-map` and the flat `BodyMap` are deleted.
4. `zones: null` marks past races (no client clock). 5. Strict nine-item validator.

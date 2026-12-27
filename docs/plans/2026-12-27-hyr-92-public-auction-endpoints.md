# HYR-92 public auction endpoints - implementation plan

Spec: `docs/specs/2026-12-27-hyr-92-public-auction-endpoints-design.md`. Backend only; TDD each task (failing spec first). Follow `~/.claude/CLAUDE.md` conventions. Conventional commits.

## Size and ticket split

Total estimate about 900 lines (tests, docs included), over the 800 cap, so split into three PRs, one layer (backend) and one actor (public) each:

| PR | Scope | Est. lines | Depends on |
|---|---|---|---|
| A. `feat(auctions): public auction detail endpoint` | shared types, module scaffold, detail endpoint, masked bid history, serverNow | ~480 | none |
| B. `feat(auctions): public auction list endpoint` | list query DTO, where builder, cursor, list db and service, throttle | ~330 | A (reuses mapper and module) |
| C. `feat(athletes): link profile zone state to auction id` | `auctionId` on profile zones, README | ~90 | none (parallel with A) |

No web changes. Follow-up tickets (not in these PRs): bidder display name capture (replaces `bidderLabel`), web spotlight consuming price and auctionId, CDN cache policy if wanted.

## PR A - detail

Files (new unless noted), all under `src/public-auctions/` except shared:

- `shared/src/public-auction.ts` - plain-type mirror and constants (`PUBLIC_AUCTION_STATUSES`, limits). ~40
- `src/public-auctions/dto/public-auction-response.ts` - types from spec. ~60
- `src/public-auctions/dto/public-auction-params.dto.ts` - `auctionId` branded via `Transform`, same as `AuctionBidParamsDto`. ~12
- `src/public-auctions/bidder-label.ts` (+ spec) - `bidderLabel(ordinal: number): string`; `assignBidderOrdinals(bids)` returns `Map<BidderId, number>` by first bid. ~50
- `src/public-auctions/public-auction-mapper.ts` (+ spec) - pure `toSummary(record, now)` using `zoneStateOf` and `minimumNextBidCents`; biddable check. ~110
- `src/public-auctions/public-auctions.db.ts` (+ unit spec, int spec) - `findDetail(id: AuctionId): Promise<AuctionDetailRecord | null>`: auction + raceEntry(athlete, race) filtered with `PUBLIC_ENTRY_BASE`, leading bid amount, visible bids ordered `placedAt asc, id asc` (select id, bidderId, amountCents, placedAt). Brands at this boundary. ~110 with tests
- `src/public-auctions/public-auctions.service.ts` (+ spec) - `getDetail(id)`: 404 `auction_not_found` (warn log), maps, ordinals over all visible bids, newest-50 slice, `bidsTruncated`, `serverNow = new Date()` captured once. ~80
- `src/public-auctions/public-auctions.controller.ts` (+ spec) - `GET public/auctions/:auctionId`, `@Throttle({ default: { limit: 60, ttl: 60_000 } })`, `@Header('Cache-Control', 'no-store')`. ~40
- `src/public-auctions/public-auctions.module.ts`; edit `src/app.module.ts` (register). ~12
- `src/public-auctions/public-auctions.contract.spec.ts` - forbidden-key scan, PII absence, two bidders get distinct labels, same bidder same label. ~70
- `src/common/public-auction-contract.spec.ts` (shared status constants vs Prisma `AuctionStatus`). ~15

Tasks:
1. Shared constants and response types; contract spec vs Prisma enum.
2. `bidder-label` + ordinals: tests for first-bid ordering, same bidder repeated, tie on `placedAt` broken by id.
3. Mapper tests: no leader gives `minNextBidCents == floor`; leader under 10_000 cents gives +500; at/over gives +5% ceil (assert via the imported function, not re-implemented); SCHEDULED, CLOSED and `closeAt <= now` give null; `state` matches `zoneStateOf`.
4. Db `findDetail` (unit with mocked Prisma, then int): hidden for unverified entry and banned athlete; excludes WITHDRAWN and PAYMENT_FAILED from bids.
5. Service: describe per condition (not found, open with bids, history over 50, no bids). Single `now`.
6. Controller + module wiring + throttle metadata assertion; contract spec.
7. Run `npm run lint`, typecheck, unit and int suites (qa-verifier).

## PR B - list

- `src/public-auctions/dto/list-public-auctions-query.dto.ts` (+ spec): `raceId`, `athleteId` (branded Transform), `zone` (`IsIn(ZONE_ORDER)`), `status` (string, MaxLength 20, validated in service), `limit` default 20 max 50, `cursor` MaxLength 200. ~60 with spec
- `src/public-auctions/auction-cursor.ts` (+ spec): encode/decode `{ closeAt: ISO, id }`, `cursor_invalid`. ~70
- `src/public-auctions/public-auction-where.ts` (+ spec): builds Prisma where from filters + `PUBLIC_ENTRY_BASE`; status set mapping (default OPEN+SCHEDULED). ~60
- edit `public-auctions.db.ts` (+ specs): `findPage({ filters, after, dir, take })` and `countVisibleBids(auctionIds)` (groupBy). ~90
- edit `public-auctions.service.ts` (+ spec): `list(query)`, `take = limit + 1`, `nextCursor`, `auction_status_invalid`, `serverNow`. ~70
- edit controller: `GET public/auctions`, throttle 45/60s, `Cache-Control: public, max-age=10`. ~15
- extend contract spec and int spec (filters race/athlete/zone, ordering both directions, cursor continuity, visibility). ~100

Tasks: DTO, cursor, where, db (unit then int), service, controller, contract, verify.

## PR C - zone link

- `src/public-athletes/zone-state.ts`: `AuctionZoneRow.auctionId: AuctionId`; `buildZones` emits `auctionId` (`null` when no row).
- `src/public-athletes/dto/public-athlete-profile-response.ts`: `PublicProfileZone.auctionId: AuctionId | null`.
- `src/public-athletes/public-athletes.db.ts`: select `id`, brand with `auctionId()`.
- Update `zone-state.spec.ts`, `public-athletes.db.spec.ts`, `public-athletes.db.int.spec.ts`, `public-athletes.service.spec.ts`, `public-athletes.contract.spec.ts` (forbidden pattern allows `auctionId`; the regex's `athleteId` entry stays).
- README line for `/public/athletes/:athleteId`; add `GET /public/auctions` rows (rows land with A and B, C only touches the athlete line).
- Web: none required (validator ignores extra keys). Optional later: add `auctionId` to `ProfileZone` in `web/src/lib/athletes/athlete-profile-api.ts`.

## Parallelism

Backend-only. PR A and PR C are independent (dispatch `backend-builder` in parallel); PR B after A. No `frontend-builder` work.

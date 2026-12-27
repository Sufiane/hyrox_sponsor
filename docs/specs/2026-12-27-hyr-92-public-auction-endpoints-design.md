# HYR-92 public auction list/detail endpoints - design

Date: 2026-12-27. Backend only. No web change, no schema change.

## Goal

Unauthenticated, throttled, read-only endpoints so the public can browse auctions and see one auction (zone, athlete, current high bid, minimum next bid, status, close time, masked bid history, server clock). Feeds the 3D body-zone spotlight and the future bid UI.

## Findings from the codebase

- Bid-increment rules (HYR-38) live in `src/bids/bid-increment.ts`: `minimumNextBidCents(leader | null, floor)`. `place-bid/bid-rules.ts` already uses it. Reuse as-is, no duplication, no move.
- Zone state is `zoneStateOf` / `buildZones` in `src/public-athletes/zone-state.ts` (`available | held | sponsored`, commit 8cf530c). The profile exposes only `{ zone, state }` per upcoming entry. No auction id, price or sponsor.
- `Bidder` has no name column (only email, card brand and last4). A sponsor or bidder name cannot be exposed. Hence the 'Bidder #N' label.
- Public visibility rule is `PUBLIC_ENTRY_BASE` (entry VERIFIED, athlete not banned). Reuse it for auctions through `raceEntry`.
- Public module pattern: `src/public-athletes` (controller, service, db, dto, pure helpers, contract spec that scans response keys for forbidden names, unit db spec, int db spec). Throttle via `@Throttle` per route over the global 60/min `ThrottlerGuard`. Cursor pattern: base64url JSON, `cursor_invalid` on bad input.
- `Auction.currentLeadingBidId` points at the leader. Bids stay in `bids` with status LEADING/OUTBID/WITHDRAWN/WON/LOST/PAYMENT_FAILED.

## API

### GET /public/auctions

Query (all optional, unknown params rejected like search): `raceId`, `athleteId`, `zone` (BodyZone), `status` (`open | scheduled | closed`), `limit` (default 20, max 50), `cursor`.

- Default (no `status`): OPEN and SCHEDULED, ordered `closeAt asc, id asc`.
- `status=closed`: ordered `closeAt desc, id desc`.
- Keyset cursor `{ closeAt, id }` (direction derived from the status filter, so not stored). Bad cursor: `cursor_invalid`.
- Invalid `zone` or `status` value: 400 via DTO validation; `status` is a passthrough string validated in the service as `auction_status_invalid` (same pattern as sort/dir in search).
- Only auctions of publicly visible entries (`PUBLIC_ENTRY_BASE`).
- Throttle 45/60s. `Cache-Control: public, max-age=10`.

### GET /public/auctions/:auctionId

- 404 `auction_not_found` if missing or entry not public. Same 404 for both (no existence leak).
- Throttle 60/60s (polling during a live auction). `Cache-Control: no-store` so `serverNow` is never stale and clients can compute clock skew.

### Response shapes (TS)

```ts
type PublicAuctionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED';

type PublicAuctionAthlete = { id: AthleteId; displayName: string; country: CountryCode | null };

type PublicAuctionRace = {
  id: RaceId; name: string; location: string; date: Date; timezone: string; division: RaceDivisionCode;
};

type PublicAuctionSummary = {
  id: AuctionId;
  zone: BodyZoneValue;
  state: PublicZoneState;            // reuse zoneStateOf: available | held | sponsored
  status: PublicAuctionStatus;
  openAt: Date;
  closeAt: Date;
  floorPriceCents: Cents;
  currentBidCents: Cents | null;     // leading bid amount, null when no bids
  bidCount: number;                  // visible bids (excludes WITHDRAWN, PAYMENT_FAILED)
  minNextBidCents: Cents | null;     // null unless status OPEN and closeAt > serverNow
  athlete: PublicAuctionAthlete;
  race: PublicAuctionRace;
};

type PublicBidHistoryItem = {
  amountCents: Cents;
  placedAt: Date;
  bidderLabel: string;               // 'Bidder #N'
  leading: boolean;
};

type PublicAuctionDetail = PublicAuctionSummary & {
  bids: PublicBidHistoryItem[];      // newest first, max 50
  bidsTruncated: boolean;
  serverNow: Date;
};

type PublicAuctionList = { items: PublicAuctionSummary[]; nextCursor: string | null; serverNow: Date };
```

Dates serialise as ISO strings. Mirror the types as plain-string/number types in `shared/src/public-auction.ts` for the later web ticket; add a contract spec so the two stay in step.

## Rules

- `minNextBidCents = minimumNextBidCents(leaderAmount | null, floor)` imported from `src/bids/bid-increment.ts`; set to null when not biddable. Biddable means status OPEN and `closeAt > now` (the same two checks `bid-rules.ts` makes).
- Bidder ordinal: per auction, distinct bidders ranked by their first visible bid (`placedAt asc, id asc`), 1-based. `bidderLabel(n) = 'Bidder #' + n`, one pure helper. The same bidder always gets the same N within one auction; N differs between auctions. Ordinal is computed over all visible bids before the newest-50 slice so labels stay stable as history grows. Once a bidder display name exists, replace the helper only (documented in the file name and the spec, not in a code comment).
- Visible bid = status not in WITHDRAWN, PAYMENT_FAILED. `leading` is true for the bid equal to `currentLeadingBidId`.
- Never expose: bidderId, email, card data, bid ids, Stripe ids, commission/fees, outcome, proof, dispute or strike data. The contract spec scans every response key against a forbidden pattern, as the profile spec does.
- Money is `Cents`; ids branded (`AuctionId`, `AthleteId`, `RaceId`); cast at the db boundary only.
- Service imports no ORM. `public-auctions.db.ts` is the only ORM file. No usecase layer (read-only passthrough plus mapping).
- Errors: `auction_not_found`, `cursor_invalid`, `auction_status_invalid`. Each logged with ids at the throw site, human-readable.

## Zone-state link (profile)

Minimal addition to the existing profile zones: `{ zone, state, auctionId: AuctionId | null }` (`null` when the entry has no auction for that zone). Lets the spotlight and CTA deep-link to `/public/auctions/:id` without a second lookup. Price and sponsor name are not added to the profile; the spotlight reads price from `GET /public/auctions?athleteId=...&raceId=...` (one call, includes `zone`, `currentBidCents`, `minNextBidCents`). Additive; the web validator (`isZone`) ignores extra keys, so no web change is required. README line for `/public/athletes/:id` updated ("no amounts, bids or bidder data" stays true, ids added).

## Open product questions

1. Sponsor name for `sponsored` zones: no bidder name exists. Spotlight can show price only until a bidder display name is added (needs bidder-name capture at card save plus consent). Separate ticket if wanted.
2. Should SCHEDULED auctions be listed publicly (current choice: yes, so users see opening time)?
3. Cache policy: detail `no-store`, list 10s. OK, or do we want CDN caching on detail with a short TTL (breaks exact skew)?
4. Closed auctions in the list: kept behind `status=closed` only. OK?
5. Show final price for sponsored closed auctions publicly (current choice: yes, `currentBidCents`).

## Testing

Unit: bidder-label, ordinal builder, cursor, where builder, mapper (min next bid null cases, clock edge `closeAt == now`), service per condition, db unit spec with mocked Prisma, contract spec (forbidden keys, two bidders same N, no PII), DTO spec, throttle metadata check. Int spec against Postgres for filters, visibility (unverified entry, banned athlete), ordering and cursor paging, ordinal stability with WITHDRAWN/PAYMENT_FAILED bids.

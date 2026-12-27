# HYR-106 public auction page + bid form with hold disclosure - design

Date: 2026-12-27. Web only (SvelteKit). No backend, schema or shared-contract change required.
Depends on: HYR-92 (public auction endpoints, merged, PR #183), HYR-61/62/64 (guest card capture, token recovery, token reissue), HYR-40/11 (bid endpoint, per-bid hold).
Out of scope: `/pay` SCA recovery page (HYR-125), bidder portal, athlete listing area (HYR-93, another worker; do not touch `web/src/lib/athlete-search/**`, `/athletes` list routes).

## Goal

A public, mobile-first auction page a sponsor can reach from an athlete's zone CTA or the race page, see the live state of one zone auction, and place a bid as a guest (email + card), with a clear statement that a bid puts a HOLD on the card, not a charge, and that the hold is released if they are outbid. Plus a browse list of auctions linked in the top nav.

## Findings from the codebase

- API (backend, merged): `GET /public/auctions` (filters `raceId`, `athleteId`, `zone`, `status` = open|scheduled|closed, `limit`, `cursor`; default OPEN+SCHEDULED by `closeAt asc`; 45/min, `max-age=10`), `GET /public/auctions/:id` (summary + `bids` newest 50 + `bidsTruncated` + `serverNow`; 60/min; `no-store`; 404 `auction_not_found`). Types already exist as plain JSON in `shared/src/public-auction.ts` (`PublicAuctionSummaryJson`, `PublicAuctionDetailJson`, `PublicAuctionListJson`). Web reuses them, no new shared file.
- `GET /public/athletes/:id` already returns `entries[].zones[] = { zone, state, auctionId | null }` (HYR-92 README). The web validator `isZone` in `web/src/lib/athletes/athlete-profile-api.ts` ignores `auctionId` today, so the web type needs it.
- Bid endpoint: `POST /auctions/:id/bids`, header `X-Bidder-Token`, body `{ amountCents, fallbackTosVersion? }`, `201 { bidId, auctionId, amountCents, status: 'LEADING', placedAt, closeAt, minimumNextBidCents }`. Throttle 10/min/IP. Errors (snake_case `message`): `validation_failed`, `bid_below_minimum`, `bid_above_maximum`, `bidder_token_required` (401), `card_declined` (402), `card_required`, `self_bid_not_allowed` (403), `auction_not_found` (404), `auction_not_open`, `already_leading` (409), `tos_version_mismatch` (400), `stripe_request_rejected` (422), `stripe_unavailable`, `stripe_misconfigured` (502), 429.
- Bidder client (`web/src/lib/bidder`): `createBidderApi`, `createBidderTokenStore(storage, now)` (key `bidder-token`, 24 h expiry), `GuestCardCapture.svelte` (props `api`, `stripeLoader`, `tokenStore`; phases to `saved`; on `saved` the token store already holds the reissued, card-capable token). Today only mounted at `/dev/card` with `sessionStorage`. It has no completion callback.
- A token minted by `setup-intents` before the card is saved is stale (token version bump on card save), so it cannot bid. Only the reissued token (after `saved`) can. The token store does not record which one it holds.
- Card replacement is first-write-wins server side (`ignored_existing_card`). A bidder whose saved card is declined (`card_declined`) cannot fix it from the page. Real gap, see follow-ups.
- No anti-snipe / close extension exists, but the page follows whatever `closeAt` the server returns (it may change).
- Formatting: `formatDollars` truncates to whole dollars. Bid minimums are not whole dollars above $100 (5% ceiling), so a cents-aware formatter is needed.
- Nav: `web/src/lib/shell/nav-model.ts` `PUBLIC_LINKS` (Races, Athletes). Tokens: `web/src/app.css` (pitch, volt, carbon, ink, line, alert, danger, success, shadow-hard) and `web/src/lib/ui/ui-classes.ts`. Existing page pattern: `+page.server.ts` calls a loader with an api built from `fetch`, `*-api.server.ts` supplies `VITE_API_BASE_URL`.
- Browser calls the API directly (`VITE_API_BASE_URL`, CORS enabled). Polling and bidding run in the browser; first paint is SSR.

## Approaches considered

1. Client-only page (fetch on mount). Rejected: blank first paint, no SEO/share preview, slow on mobile.
2. SSR load plus client polling plus client bid POST (recommended). First paint is real data, the page degrades to a static snapshot without JS, only the form and live parts need JS.
3. SvelteKit form action proxying bids through the web server. Rejected: bidder token and Stripe flow already run client-side; the proxy adds a hop and moves the token to a cookie for no gain, and the 10/min throttle is per client IP so it would collapse to the web server IP.

## Design

### Routes

- `/auctions` (browse). `+page.server.ts` reads `raceId`, `athleteId`, `zone`, `status` (default open+scheduled) and `cursor` from the URL, calls `GET /public/auctions`. Filter chips for status (Open, Upcoming, Closed), zone select, optional race/athlete chips when those params are present. "Load more" is a link to `?cursor=` (keyset, no JS needed). Cards: zone, athlete, race, high bid or floor, countdown text (static from server data plus tick), status badge. Not in `PUBLIC_LINKS` order change beyond adding `{ href: '/auctions', label: 'Auctions' }` between Races and Athletes.
- `/auctions/[auctionId]` (detail). `+page.server.ts` loads detail (passing client IP like athlete search does, so SSR calls do not share one throttle bucket). 404 and 400 map to SvelteKit 404, other failures 502, same as `loadProfilePage`.
- Entry points: `SponsorCta` gets a per-zone deep link (selected zone with `auctionId` and state != sponsored shows "View auction" to `/auctions/:id`; sponsored zone with `auctionId` shows "See final price"); race page (`/results/[raceId]`) gets a "Sponsor zones in this race" link to `/auctions?raceId=...`. The 3D/SVG spotlight itself is not changed.

### Units (each one purpose, own spec)

All under `web/src/lib/auctions/` unless noted. No barrels, explicit return types, snake_case error codes, nested describes in specs.

| Unit | Purpose |
|---|---|
| `public-auction-api.ts` | `createPublicAuctionApi({ baseUrl, fetchImpl, clientIp? })` with `list(params)` and `get(id)` returning `ApiResult`. Runtime validators for the JSON (reject malformed as `request_failed`, same pattern as `athlete-profile-api.ts`). Types re-exported from `shared/src/public-auction.ts`. |
| `public-auction-api.server.ts` | Server-side factory with `VITE_API_BASE_URL`. |
| `auction-clock.ts` | Pure. `clockOffsetMs(serverNowIso, receivedAtMs, rttMs)`, `serverNowMs(offset, clientNowMs)`, `remainingMs(closeAt, now)`, `countdownParts(ms)`, `countdownText(ms)`, `countdownAnnouncement(ms)` (sparse screen-reader text). |
| `auction-phase.ts` | Pure. Derives UI phase from detail + clock: `scheduled | open | closing | closed`. `closing` = `closeAt` passed locally but server has not yet said CLOSED (form disabled, forced refetch). The server `status` always wins on conflict. |
| `auction-poller.ts` | Visibility-aware polling loop, injectable timers and `fetch`. See polling below. |
| `format-cents.ts` (in `web/src/lib/auctions/`) | `formatCents(cents)` shows `$1,234` or `$1,234.56` when not whole; `parseDollarsToCents(text)` string-based, no float math, null when invalid. Does not modify `format-dollars.ts`. |
| `bid-api.ts` | `createBidApi(baseUrl, fetchImpl)`: `placeBid(auctionId, amountCents, token, fallbackTosVersion | null)`. |
| `bid-errors.ts` | Code to `{ message, kind }` map. Kinds drive UI: `refresh` (bid_below_minimum, auction_not_open, auction_not_found), `already_leading`, `needs_card` (card_required, bidder_token_required), `card_declined`, `self_bid`, `retry` (stripe_unavailable, 502, request_failed), `throttled` (429), `generic`. |
| `own-bid-memory.ts` | Remembers this browser's last bid per auction in `sessionStorage` (`{ amountCents, placedAt }`), plus a `cardReady` flag. Pure functions `deriveBidStanding(detail, ownBid)` returns `none | leading | outbid`, `matchOwnHistoryRow`. |
| `AuctionSummary.svelte` | Zone, athlete (link to profile), race, status badge, high bid (or "No bids yet, floor $X"), min next bid, bid count. |
| `Countdown.svelte` | Visible ticking text (`aria-hidden`), plus sparse `role="timer"` / polite live region announcements (minute marks, last 10 s). Takes `targetIso`, `offsetMs`. |
| `BidHistory.svelte` | Masked `Bidder #N` list, newest first, highlights the user's own bid with "You", truncation note. |
| `AuctionStatusBanner.svelte` | `role="status"` banners: scheduled (opens at), closing, closed (final price or "ended with no bids"), outbid, leading, reconnecting. |
| `BidForm.svelte` | See below. |
| `AuctionCard.svelte`, `AuctionFilters.svelte` | List page pieces. |
| `bidder-session.ts` (in `web/src/lib/bidder/`) | Browser factory for `{ api, tokenStore, stripeLoader }` so `/dev/card` and the auction page share one construction (replaces the inline setup in `/dev/card`). |
| `GuestCardCapture.svelte` (edit) | Add optional `onsaved?: () => void` prop, called once on entering `saved`. Nothing else changes. |

### BidForm behaviour

- Visible only in phase `open` and not self-evidently blocked. In `scheduled` show "Opens {time}" with no form; in `closing`/`closed` no form.
- Step 1, identify and save card: when `cardReady` is false render `GuestCardCapture` (email, then Stripe card element). `onsaved` sets `cardReady` and reveals step 2. When `cardReady` is true and a token exists, step 1 collapses to "Bidding with your saved card" plus a "Not you? Use another email" link (clears token and flag).
- Step 2, amount: one input (`inputmode="decimal"`, label "Your bid (USD)"), prefilled with `minNextBidCents`, a "Bid minimum" button, helper text with the minimum and the next increment rule, inline validation (below minimum, above 1,000,000 USD max, not a number). Submit label states the amount: "Place $120 bid".
- Hold disclosure, always rendered immediately above the submit button, never collapsed, not a tooltip. Copy (final wording needs product/legal review, flagged):
  - Heading: "This places a hold, not a charge"
  - "We will ask your card to reserve {amount}. Nothing is charged now."
  - "If someone outbids you, we release the hold automatically. Your bank can take a few business days to show the funds as available again."
  - "If you are still the high bidder when the auction closes, the hold is captured and your card is charged {amount}. Holds can expire after about 7 days; if yours has, your saved card is charged instead."
  - "Payment is kept in escrow until the athlete's proof is accepted." Link to `/terms`.
  - Outbid and winning states reuse the same wording blocks (single source `hold-copy.ts`, pure, tested).
- Optional consent checkbox (default off): "If the winning bid can't be paid, I agree the spot may go to the next highest bidder, and my card is charged my own bid (see Terms)". When checked, sends `fallbackTosVersion = TOS_VERSION` from `@hyrox-sponsor/shared/tos-version`. Unchecked sends nothing. It is the documented HYR-69 follow-up; isolated in the last plan task so it can be dropped if legal copy is not ready.
- Submit: disabled while pending (double-submit guard), `aria-busy`. On `201`: store own bid, update local detail from the response (`currentBidCents`, `closeAt`, `minNextBidCents = minimumNextBidCents`, status standing `leading`), trigger an immediate poll, show success status "You are the high bidder".
- Error mapping per kind: `refresh` fetches fresh detail, shows the new minimum, keeps the user's typed value if still valid. `already_leading` shows "You already hold the high bid". `needs_card` clears token and flag and goes back to step 1. `card_declined` shows "Your card was declined. The bid was not placed." with no recovery action beyond retry (gap, follow-up). `self_bid` explains. `retry` keeps the form and offers retry. `throttled` says wait a minute. All errors `role="alert"` and focus moved to the alert.
- Own-bid outbid: if standing becomes `outbid`, a prominent banner "You were outbid. Your hold of {own amount} is being released." and the form re-opens with the new minimum.

### Live data and clock

- Offset: `offset = serverNow - (receivedAt - rtt/2)`, recomputed on every poll response. Countdown uses `Date.now() + offset`, never the client clock alone. SSR provides the first `serverNow`; on mount the poller does an immediate fetch so the offset is calibrated within one round trip (SSR-to-hydration delay would otherwise skew it).
- Countdown ticks every 1 s via one interval in the component, cleared on destroy. Phase `closing` when remaining <= 0 but server not CLOSED: form disabled, banner "Closing", poll every 2 s until the server reports CLOSED (cap 30 s then fall back to normal interval).
- Polling (`auction-poller.ts`): detail every 5 s while OPEN and tab visible (12 req/min, under the 60/min throttle), 15 s while SCHEDULED, off when CLOSED after one final fetch. Pauses on `document.hidden`, refetches immediately on `visibilitychange` to visible and on `online`. Failure backoff 5, 10, 30 s, keep last good data and show the "Reconnecting" status. 429 backs off to 30 s. Stops on destroy. Respects `no-store` (cache-busting not needed).
- Updates are applied only when the response is newer than the current (compare `serverNow`), so slow out-of-order responses cannot roll the page back.

### States matrix

loading (SSR, rarely visible; client skeleton only during route transition), scheduled, open (no bids), open (bids), leading (you), outbid (you), closing, closed (sold/ended no bids), reconnecting (poll failing), error (SSR 502 via `+error.svelte`), 404.

### Layout and a11y

- Mobile first, 390 px: single column; summary card, then countdown plus current bid as a sticky-free hero (`HERO_CLASS`, `EYEBROW_CLASS`, volt on pitch), bid form, history. Two columns from `md`: summary and history left, sticky form right. Tap targets >= 44 px (`min-h-11`), inputs 16 px font to avoid iOS zoom. Existing tokens and classes only; add classes to `ui-classes.ts` only if two or more components need them.
- One `h1` (zone and athlete), landmarks via AppShell `main`. Live regions: one polite `role="status"` for state changes, countdown announcements are sparse, no per-second announcements. Errors `role="alert"`. Focus ring via existing constants. Color is never the only status signal (badge text). Respect `prefers-reduced-motion` (no animated counters).
- Page title `"{zone} - {athlete} | Auction"`, `noindex` like the profile page.

### Error and edge cases

- Poll 404 mid-session (auction hidden because athlete banned): show "This auction is no longer available" and stop polling.
- `closeAt` changes between polls: countdown follows it, announcement says "Closing time updated".
- Token expired (store returns null): treated as `cardReady` false, capture shown again (recovery panel link is already in `GuestCardCapture`).
- sessionStorage unavailable (private mode): in-memory fallback already in token store; own-bid memory degrades to in-memory, outbid detection works for the page lifetime.
- JS disabled: server-rendered summary, history, status. Form needs JS (Stripe), page says so.

## Decisions taken (no interactive user, defaults chosen)

1. Token storage: `sessionStorage` with the existing key (same as `/dev/card`). Not localStorage: a 24 h bearer token that can place holds on a card should not outlive the tab by default; the recovery email flow covers lost sessions.
2. `cardReady` flag stored beside the token (session), set by `GuestCardCapture.onsaved`, cleared with the token. Avoids a guaranteed 401 for a stale pre-card token.
3. Outbid detection is client-side: own bid remembered per auction; outbid when `currentBidCents > own.amountCents` (amounts are strictly increasing). The public API carries no bidder identity, so this is the only way without a backend change.
4. Polling 5 s open / 15 s scheduled, pause when hidden. Websockets/SSE rejected for this ticket (no backend support, YAGNI).
5. Amount entry in dollars with cents allowed; conversion string-based to integer cents.
6. Fallback-consent checkbox included, default off, last task, droppable.
7. List uses link-based "Load more" (cursor in URL) rather than infinite scroll: works without JS, back-button friendly.
8. Hold copy states "about 7 days" and the off-session fallback charge, because HYR-12 option (c) does both. Wording flagged for legal review.

## Open questions / follow-ups (separate tickets, not footnotes)

1. Replace a declined/unusable saved card: backend keeps the first card (`ignored_existing_card`), so `card_declined` and `card_required` after a declined card dead-end. Needs backend (card replace endpoint) plus web.
2. HYR-125 `/pay` SCA recovery: `stripe_request_rejected` or authentication-required declines currently show a generic decline message.
3. Bidder portal/own bids list (out of scope).
4. Real sponsor name on sponsored zones (no bidder name exists, HYR-92 question 1).
5. Hold copy and fallback-consent copy legal review.
6. SSE or push for live updates if 5 s polling load becomes an issue (60/min per IP throttle can bite users behind one NAT, such as an event venue).
7. Optional: show race-local close time as well as viewer-local time (default shows viewer-local with timezone abbreviation).

## Testing

Vitest + Testing Library, same as the rest of `web/`. Pure units: clock offset and countdown edges (0, negative, DST-independent), phase derivation, cents parse/format (`$105.01`, `1e3`, `.5`, 3 decimals rejected), bid-error kinds, own-bid standing (equal, higher, none), poller with fake timers (visibility pause, backoff, out-of-order discard, stop on CLOSED, stop on destroy). Components: BidForm per phase and per error kind, disclosure always present before the submit button, double-submit guard, token cleared on `needs_card`; GuestCardCapture `onsaved` fires once; list filters to URL; SponsorCta link per zone state; nav link and active state. Route specs follow `athlete-page.spec.ts`. Manual: Playwright against the extended mock API at `.context/tmp/mock-api` (copied from the montpellier checkout, new endpoints `GET /public/auctions`, `GET /public/auctions/:id` with advancing `serverNow` and a bid-placing `POST`, scenarios scheduled/open/closing/closed/outbid), desktop 1280 and mobile 390 screenshots under `.context/screenshots/auction/`. `.context` is untracked.

## Size and split

Estimated ~2,400 lines with tests, far over the ~800 cap, one layer (web) and one actor (public). Four sequential web slices, each independently mergeable and under the cap; see `docs/plans/2026-12-27-hyr-106-public-auction-page-bid-form.md` for per-slice estimates and task breakdown.

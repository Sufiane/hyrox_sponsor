# HYR-106 Public Auction Page + Bid Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Public `/auctions` browse list and `/auctions/[auctionId]` page with live countdown, polling, masked bid history and a guest bid form (email + card capture + hold disclosure), reachable from the athlete CTA, race page and top nav.

**Architecture:** SSR load for first paint, browser polling and bid POST against `VITE_API_BASE_URL`. Pure, injectable units (clock, phase, poller, cents, own-bid memory) under `web/src/lib/auctions/`, thin Svelte components on top. Backend untouched; shared JSON types from `shared/src/public-auction.ts` are reused.

**Tech Stack:** SvelteKit 3, Svelte 5 runes, Tailwind 4, Vitest + Testing Library + jsdom, Stripe.js (existing loader), Playwright (manual screenshots only, not a repo dependency).

**Spec:** `docs/specs/2026-12-27-hyr-106-public-auction-page-bid-form-design.md`

## Global Constraints

- Web only. No change under `src/` (backend), `prisma/`, `shared/`. If a task seems to need one, stop and flag it.
- Do not touch `web/src/lib/athlete-search/**` or `web/src/routes/athletes/+page*` (HYR-93 area). `web/src/routes/athletes/[athleteId]` and `web/src/lib/athletes/**` (profile, SponsorCta) are allowed.
- Every dependency pinned exactly; this plan adds none.
- Explicit return types on every function/method. No single-letter variables (except `i` in indexed loops). No inline `if`; braces, body on its own line. Blank line before `if/for/while/return/throw` unless first in block. No nested function declarations. No `!!`. `readonly` constructor params. Numeric separators for literals of 5+ digits. No barrel files. No comments unless a non-obvious why.
- Error codes are snake_case strings; human-readable detail only in logs/UI copy.
- Tests: nested `describe` per condition (`when ...`), short `it` titles stating outcome, shared setup in the condition's `beforeEach`.
- Use only existing tokens and `web/src/lib/ui/ui-classes.ts` classes. Mobile usable at 390 px, tap targets >= 44 px (`min-h-11`), inputs 16 px font.
- Commits: Conventional Commits, lowercase imperative, end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before committing implementation work (user rule); commit commands below are for after that go-ahead.
- Verify per slice: `npm --workspace web run test`, `npm --workspace web run check`, and the repo `verify` script if present. Date today 2026-12-27.
- Branch naming: `hyr-106` (slice branches `hyr-106-a` .. `hyr-106-d` or Linear sub-ticket keys), renamed before first push.

## Proposed ticket split (four sequential web slices, same actor, same layer)

| Slice | Scope | Depends on | Est. lines (with tests) |
|---|---|---|---|
| A | API client + validators, cents helpers, `/auctions` list, nav link, race page link | none | ~620 |
| B | Detail page read path: clock, phase, summary, countdown, history, banner, SSR route, SponsorCta + profile `auctionId` deep link | A | ~780 |
| C | Live updates: poller, serverNow offset reconciliation, closing state, reconnecting banner | B | ~420 |
| D | Bid form: bid api/errors, hold copy, own-bid memory + outbid, `GuestCardCapture.onsaved`, `bidder-session`, fallback consent | C | ~780 |

Follow-ups as their own tickets (not in this plan): card replace after decline, HYR-125 `/pay` SCA page, bidder portal, sponsor name on sponsored zones, hold/consent copy legal review, SSE. Dev harness tasks (mock API, screenshots) live in `.context/` (untracked) and do not count toward PR size. Slice B is the tightest: if it lands above ~800, move the SponsorCta/profile task (B6) into the head of slice C.

## File structure

Create (all with a sibling `.spec.ts`):
- `web/src/lib/auctions/public-auction-api.ts`, `public-auction-api.server.ts`
- `web/src/lib/auctions/format-cents.ts`
- `web/src/lib/auctions/auction-list-loader.ts`, `auction-detail-loader.ts`, `auction-list-url.ts`
- `web/src/lib/auctions/AuctionCard.svelte`, `AuctionFilters.svelte`
- `web/src/lib/auctions/auction-clock.ts`, `auction-phase.ts`
- `web/src/lib/auctions/AuctionSummary.svelte`, `Countdown.svelte`, `BidHistory.svelte`, `AuctionStatusBanner.svelte`
- `web/src/lib/auctions/auction-poller.ts`
- `web/src/lib/auctions/bid-api.ts`, `bid-errors.ts`, `hold-copy.ts`, `own-bid-memory.ts`, `BidForm.svelte`
- `web/src/lib/bidder/bidder-session.ts`
- `web/src/routes/auctions/+page.server.ts`, `+page.svelte`, `auctions-page.spec.ts`
- `web/src/routes/auctions/[auctionId]/+page.server.ts`, `+page.svelte`, `auction-page.spec.ts`

Modify:
- `web/src/lib/shell/nav-model.ts` (+spec), `web/src/lib/athletes/athlete-profile-api.ts` (+spec), `web/src/lib/athletes/SponsorCta.svelte` (+spec), `web/src/lib/athletes/profile-fixtures.ts`
- `web/src/routes/results/[raceId]/+page.svelte`
- `web/src/lib/bidder/GuestCardCapture.svelte` (+spec), `web/src/routes/dev/card/+page.svelte`

Dev only (untracked): `.context/tmp/mock-api/server.mjs` (copied then extended), `.context/tmp/shoot-auction.mjs`, `.context/screenshots/auction/`.

---

## Slice A: API client, list page, entry points (~620)

### Task A1: Cents helpers

**Files:** Create `web/src/lib/auctions/format-cents.ts`, `format-cents.spec.ts`.

**Interfaces:**
- Produces: `formatCents(cents: number): string`, `parseDollarsToCents(text: string): number | null`.

- [ ] **Step 1: Failing spec.** Cases: `formatCents(12_000)` is `$120`; `formatCents(12_963)` is `$129.63`; `formatCents(500)` is `$5`; `formatCents(100_000_000)` is `$1,000,000`. `parseDollarsToCents`: `'120'` -> 12_000, `'120.5'` -> 12_050, `'120.05'` -> 12_005, `' 1,200 '` -> 120_000, `'.5'` -> 50, and null for `''`, `'abc'`, `'1.234'`, `'-5'`, `'1e3'`, `'0'`.
- [ ] **Step 2: Run** `npm --workspace web run test -- format-cents` -> FAIL (module missing).
- [ ] **Step 3: Implement.** `Intl.NumberFormat('en-US', {style:'currency', currency:'USD'})`; drop `.00` when whole. Parse with one regex `^\d+(\.\d{1,2})?$|^\.\d{1,2}$` after stripping spaces and commas, integer math on the split parts, never `parseFloat`.
- [ ] **Step 4: Run** -> PASS.
- [ ] **Step 5: Commit** `feat(web): add cents format and parse helpers for auctions`.

### Task A2: Public auction API client

**Files:** Create `public-auction-api.ts`, `public-auction-api.server.ts`, spec.

**Interfaces:**
- Consumes: `sendJson`, `REQUEST_FAILED`, `ApiResult` from `../results/api-result.ts`; types from `@hyrox-sponsor/shared/public-auction` (`PublicAuctionSummaryJson`, `PublicAuctionDetailJson`, `PublicAuctionListJson`, `PublicAuctionStatusFilter`).
- Produces:
```ts
export interface AuctionListParams { raceId?: string; athleteId?: string; zone?: string; status?: PublicAuctionStatusFilter; limit?: number; cursor?: string }
export interface PublicAuctionApi {
  list(params: AuctionListParams): Promise<ApiResult<PublicAuctionListJson>>;
  get(auctionId: string): Promise<ApiResult<PublicAuctionDetailJson>>;
}
export function createPublicAuctionApi(options: { baseUrl: string; fetchImpl?: typeof fetch; clientIp?: string | null }): PublicAuctionApi;
// server file
export function publicAuctionApi(fetchImpl: typeof fetch, clientIp: string | null): PublicAuctionApi;
```
Model the client-ip header on `athlete-search-api.ts` (read it first and copy its header name).

- [ ] **Step 1: Failing spec.** `list` builds `GET {base}/public/auctions?raceId=..&status=open` (omits undefined keys, encodes values); `get` encodes the id; returns error result `{ok:false,status:404,code:'auction_not_found'}` through; malformed body (missing `bids`, `status:'WEIRD'`, `minNextBidCents` string) returns `REQUEST_FAILED`; valid fixtures pass. Put fixtures in `auction-fixtures.ts` (`summaryFixture`, `detailFixture`, `listFixture`, overridable) for reuse by later specs.
- [ ] **Step 2: Run** -> FAIL.
- [ ] **Step 3: Implement** validators (`isSummary`, `isDetail`, `isList`) using `PUBLIC_AUCTION_STATUSES`, `PUBLIC_ZONE_STATES`, `BODY_ZONES`.
- [ ] **Step 4: Run** -> PASS. **Step 5: Commit** `feat(web): add public auction api client`.

### Task A3: List URL parsing and loader

**Files:** Create `auction-list-url.ts`, `auction-list-loader.ts`, specs.

**Interfaces:**
- Produces: `parseAuctionListParams(url: URLSearchParams): AuctionListParams` (unknown or invalid `status`/`zone` dropped; default status omitted = server default); `auctionListHref(params: AuctionListParams): string`; `loadAuctionList(api: Pick<PublicAuctionApi,'list'>, params): Promise<{ params; status: 'ok'|'rate_limited'|'invalid'|'unavailable'; page: PublicAuctionListJson | null }>` (429 -> `rate_limited`, 400 -> `invalid`, else `unavailable`, mirrors `athlete-search-loader.ts`).

- [ ] **Step 1-2: Failing specs** for each branch (`when status is invalid`, `when the api returns 429`, ...). **Step 3-4: Implement, pass.** **Step 5: Commit** `feat(web): add auction list loader`.

### Task A4: List components and `/auctions` route

**Files:** Create `AuctionCard.svelte`, `AuctionFilters.svelte`, `web/src/routes/auctions/+page.server.ts`, `+page.svelte`, `auctions-page.spec.ts`, component specs.

**Interfaces:**
- Consumes: A1-A3, `BODY_ZONE_LABELS`, `PageHeader`/`Breadcrumbs` from `lib/shell`, `formatRaceDate`, `divisionLabel`, `CARD_BOLD_CLASS`, `BADGE_*`.
- Produces: `AuctionCard` props `{ auction: PublicAuctionSummaryJson }` linking to `/auctions/{id}`, showing zone label, athlete, race + date, status badge (text, not color alone), high bid or "No bids, from {floor}", closing time text.

- [ ] **Step 1: Failing specs.** Card: renders high bid vs floor, link href, status badge text per status. Filters: status chips are links (`aria-current` on active), zone select navigates via URL (`goto` injectable like `debounced-navigator`'s pattern if reused, else plain `<form method="get">` with no JS). Page: empty state "No auctions match", `rate_limited` and `unavailable` messages with `role="alert"`, "Load more" link present only when `nextCursor`.
- [ ] **Step 2: Run** -> FAIL. **Step 3: Implement**; `+page.server.ts` uses `publicAuctionApi(fetch, clientIp)` (copy how `athletes/+page.server.ts` obtains `clientIp` via `lib/server/client-ip.ts`, read-only reference, do not edit that file). Grid single column at 390 px, two from `sm`.
- [ ] **Step 4: Run** -> PASS. **Step 5: Commit** `feat(web): add public auctions list page`.

### Task A5: Nav link and race page link

**Files:** Modify `nav-model.ts` (`PUBLIC_LINKS` gets `{ href: '/auctions', label: 'Auctions' }` after Races), `nav-model.spec.ts`, `web/src/routes/results/[raceId]/+page.svelte`; extend an existing race page spec if present, else add an assertion in the closest existing spec.

- [ ] **Step 1: Failing specs:** `navGroups('anon')` and `'athlete'` and `'pending'` include Auctions; `isActive('/auctions/abc', link)` true; race page renders link `href="/auctions?raceId={id}"` with text "Sponsor zones in this race".
- [ ] **Step 2-4:** implement and pass. **Step 5: Commit** `feat(web): link auctions in nav and race page`.

---

## Slice B: Detail page read path (~780)

### Task B1: Auction clock

**Files:** Create `auction-clock.ts`, spec.

**Interfaces:**
```ts
export function clockOffsetMs(serverNowIso: string, receivedAtMs: number, roundTripMs: number): number; // serverNow - (receivedAt - rtt/2)
export function remainingMs(targetIso: string, nowMs: number, offsetMs: number): number; // target - (now + offset)
export function countdownText(ms: number): string; // '2d 03h', '03h 12m', '12m 05s', '00:09', 'Closing'
export function countdownAnnouncement(ms: number): string | null; // non-null only at day/hour/minute marks and last 10 s
```
- [ ] **Step 1: Failing spec** with `describe('when the client clock is ahead')`, `behind`, `when remaining is zero or negative` (text `Closing`, announcement null), boundary values 59_999, 60_000, 3_600_000, 86_400_000. **Steps 2-4** red/green. **Step 5: Commit** `feat(web): add auction clock helpers`.

### Task B2: Phase derivation

**Files:** Create `auction-phase.ts`, spec.

**Interfaces:** `export type AuctionPhase = 'scheduled' | 'open' | 'closing' | 'closed'`; `derivePhase(status: PublicAuctionStatus, remainingToCloseMs: number): AuctionPhase` (server CLOSED always `closed`; OPEN with remaining <= 0 is `closing`; SCHEDULED stays `scheduled` even if `openAt` passed locally).
- [ ] TDD per branch, commit `feat(web): derive auction phase`.

### Task B3: Presentational components

**Files:** Create `AuctionSummary.svelte`, `Countdown.svelte`, `BidHistory.svelte`, `AuctionStatusBanner.svelte` + specs.

**Interfaces:**
- `AuctionSummary` props `{ auction: PublicAuctionSummaryJson; phase: AuctionPhase }`.
- `Countdown` props `{ targetIso: string; offsetMs: number; label: string }`; visible text `aria-hidden`, one `role="timer"` live region updated only when `countdownAnnouncement` returns non-null; one 1 s interval cleared in `onDestroy`; accepts injectable `now: () => number` default `Date.now`.
- `BidHistory` props `{ bids: PublicBidHistoryItemJson[]; truncated: boolean; ownMatch?: (bid) => boolean }` (own matching used in slice D; accept now, default none). Empty state "No bids yet".
- `AuctionStatusBanner` props `{ phase; auction; standing?: 'none'|'leading'|'outbid'; reconnecting?: boolean }`, `role="status"`.

- [ ] **Step 1: Failing specs:** summary shows "No bids yet, floor $X" vs high bid vs min next bid only when `minNextBidCents != null`; countdown ticks with fake timers and does not re-announce each second; history rows show `Bidder #N`, `Leading` badge, truncation note; banner text per phase (scheduled shows open time, closed with bids shows final price, closed no bids). **Steps 2-4**, **Step 5: Commit** `feat(web): add auction detail components`.

### Task B4: Detail loader and route

**Files:** Create `auction-detail-loader.ts` (+spec), `web/src/routes/auctions/[auctionId]/+page.server.ts`, `+page.svelte`, `auction-page.spec.ts`.

**Interfaces:** `loadAuctionDetail(api: Pick<PublicAuctionApi,'get'>, id: string): Promise<PublicAuctionDetailJson>` (404/400 -> `error(404,'Not found')`, other -> `error(502,'Auction is unavailable right now')`, same as `profile-loader.ts`). Page `data` = detail JSON; computes initial `offsetMs = clockOffsetMs(data.serverNow, Date.now(), 0)`.

- [ ] **Step 1: Failing specs:** loader branches; page renders h1 "{zone label} - {athlete}", countdown to `closeAt` when open and to `openAt` when scheduled, no form region in this slice, `closed` banner, title and `noindex`. **Steps 2-4.** Layout: breadcrumbs (Auctions > athlete), hero (HERO_CLASS) with countdown + high bid, summary, history; single column at 390 px, `md:grid-cols-[2fr_1fr]`. **Step 5: Commit** `feat(web): add public auction detail page`.

### Task B5: Profile `auctionId` and SponsorCta deep link

**Files:** Modify `athlete-profile-api.ts` (+spec, `profile-fixtures.ts`), `SponsorCta.svelte` (+`SponsorCta.spec.ts`).

**Interfaces:** `ProfileZone` gains `auctionId: string | null`; `isZone` requires `auctionId === null || typeof string`. `spotlightZonesFromProfile` unchanged. SponsorCta: when `selectedZone` has an `auctionId` for the selected race show primary link "View auction for {zone label}" to `/auctions/{id}` (sponsored: "See final price"); no selected zone keeps current race CTA.
- [ ] **Step 1: Failing specs** (validator accepts null and string, rejects number; CTA link per state; no link when `auctionId` null). **Steps 2-4**; update fixtures. **Step 5: Commit** `feat(web): link athlete zone cta to the auction page`.

(Slice B tasks B1-B5 map to spec "Routes", "Units", "Layout and a11y". Dev harness task B6, untracked: copy `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/mock-api/server.mjs` to `.context/tmp/mock-api/server.mjs` in this workspace (read-only on the source), add `GET /public/auctions` and `GET /public/auctions/:id` (fixtures: scheduled, open no bids, open with 6 bids and floor above $100, closing in 20 s, closed sold, closed no bids), add `auctionId` to mock profile `zones`, `serverNow` returned fresh per request, then screenshot `/auctions`, `/auctions/:id` states at 1280 and 390 wide to `.context/screenshots/auction/`.)

---

## Slice C: Live updates (~420)

### Task C1: Poller

**Files:** Create `auction-poller.ts`, spec.

**Interfaces:**
```ts
export interface AuctionPollerOptions {
  get: () => Promise<ApiResult<PublicAuctionDetailJson>>;
  onUpdate: (detail: PublicAuctionDetailJson, meta: { receivedAtMs: number; roundTripMs: number }) => void;
  onError: (failure: { status: number; code: string }) => void;
  getStatus: () => PublicAuctionStatus;       // drives the interval
  isClosing: () => boolean;                    // 2 s cadence, capped 30 s
  now: () => number;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  isHidden: () => boolean;
}
export interface AuctionPoller { start(): void; stop(): void; pollNow(): Promise<void>; onVisibilityOrOnline(): void }
export function createAuctionPoller(options: AuctionPollerOptions): AuctionPoller;
```
Rules (spec "Live data"): 5 s open, 15 s scheduled, one last fetch then stop on CLOSED, 2 s while closing, pause when hidden, immediate fetch on resume, backoff 5/10/30 s on failure and 30 s on 429, discard responses whose `serverNow` is older than the last applied, stop on 404 (`onError` called with 404) and on `stop()`, never overlap in-flight requests.

- [ ] **Step 1: Failing spec** with fake timers; one `describe` per rule above (`when the tab is hidden`, `when a response is older than the last applied`, `when the request fails three times`, ...). **Steps 2-4**; **Step 5: Commit** `feat(web): add visibility-aware auction poller`.

### Task C2: Wire polling into the page

**Files:** Modify `[auctionId]/+page.svelte`, `auction-page.spec.ts`, `AuctionStatusBanner.svelte` (+spec).

- [ ] **Step 1: Failing specs:** page applies a polled update (new high bid appears, min next bid changes, history gains a row); offset recalculated from poll; `closing` phase shown when `closeAt` passes locally and server still OPEN; reverts to normal after CLOSED; reconnecting banner on `onError` keeps last data; "This auction is no longer available" on 404 and polling stops; poller stopped on destroy. Immediate `pollNow()` on mount to calibrate offset.
- [ ] **Step 2-4:** implement with `$state` detail, `$effect` for lifecycle, `document.visibilitychange` and `online` listeners added/removed in the effect cleanup. **Step 5: Commit** `feat(web): poll the auction page for live updates`.

(Dev harness C3, untracked: mock `POST` and a scripted outbid so polling visibly changes; Playwright check with a throttled network for the reconnecting banner.)

---

## Slice D: Bid form (~780)

### Task D1: Bid API and error mapping

**Files:** Create `bid-api.ts`, `bid-errors.ts`, specs.

**Interfaces:**
```ts
export interface PlaceBidResponse { bidId: string; auctionId: string; amountCents: number; status: 'LEADING'; placedAt: string; closeAt: string; minimumNextBidCents: number }
export interface BidApi { placeBid(input: { auctionId: string; amountCents: number; token: string; fallbackTosVersion: string | null }): Promise<ApiResult<PlaceBidResponse>> }
export function createBidApi(baseUrl: string, fetchImpl: typeof fetch): BidApi; // POST {base}/auctions/{id}/bids, x-bidder-token, body omits fallbackTosVersion when null
export type BidErrorKind = 'refresh' | 'already_leading' | 'needs_card' | 'card_declined' | 'self_bid' | 'retry' | 'throttled' | 'generic';
export function bidError(code: string, status: number): { kind: BidErrorKind; message: string };
```
Mapping per spec (bid_below_minimum, auction_not_open, auction_not_found -> refresh; already_leading; card_required, bidder_token_required -> needs_card; card_declined; self_bid_not_allowed; stripe_unavailable, stripe_misconfigured, request_failed, 502 -> retry; 429 -> throttled; others generic).
- [ ] TDD each code via `it.each`; commit `feat(web): add bid api and error mapping`.

### Task D2: Hold copy

**Files:** Create `hold-copy.ts`, spec.

**Interfaces:** `holdDisclosure(amountCents: number): { heading: string; lines: string[] }`, `outbidNotice(ownAmountCents: number): string`, `leadingNotice(amountCents: number): string`, `FALLBACK_CONSENT_LABEL: string`. Spec asserts disclosure contains "hold", "not a charge" (case-insensitive), "released" and the formatted amount, and never the word "charged" without "not" in the first line. Wording per spec section "Hold disclosure".
- [ ] TDD; commit `feat(web): add bid hold disclosure copy`.

### Task D3: Own-bid memory and standing

**Files:** Create `own-bid-memory.ts`, spec.

**Interfaces:**
```ts
export interface OwnBid { amountCents: number; placedAt: string }
export interface OwnBidMemory { getBid(auctionId: string): OwnBid | null; setBid(auctionId: string, bid: OwnBid): void; isCardReady(): boolean; setCardReady(ready: boolean): void; clear(): void }
export function createOwnBidMemory(storage: TokenStorage | null): OwnBidMemory; // keys 'own-bid:{id}', 'bidder-card-ready'
export type BidStanding = 'none' | 'leading' | 'outbid';
export function deriveBidStanding(detail: Pick<PublicAuctionDetailJson,'currentBidCents'>, own: OwnBid | null): BidStanding;
export function isOwnHistoryBid(bid: PublicBidHistoryItemJson, own: OwnBid | null): boolean; // amountCents and placedAt equal
```
Reuse `TokenStorage` from `bidder-token-store.ts`. Storage failures degrade to memory (follow that file's try/catch pattern).
- [ ] TDD (`when current equals own` leading, `when current is higher` outbid, `when no own bid` none, storage throws); commit `feat(web): remember own bid for outbid detection`.

### Task D4: Card capture callback and shared browser session

**Files:** Modify `GuestCardCapture.svelte` (+spec), `web/src/routes/dev/card/+page.svelte`; Create `web/src/lib/bidder/bidder-session.ts`, spec.

**Interfaces:** `GuestCardCapture` Props gain `onsaved?: () => void`, called exactly once when phase becomes `saved` (not on unmount-after-save path). `createBrowserBidderSession(): { api: BidderApi; tokenStore: BidderTokenStore; stripeLoader: StripeLoader; baseUrl: string; storage: TokenStorage | null }` using `sessionStorage` when defined, `import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000'`, `createStripeLoader(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY)`.
- [ ] **Step 1: Failing spec:** `onsaved` called once after save, not called on decline, not called twice on re-render. **Step 2-4**; refactor `/dev/card` to the session factory. **Step 5: Commit** `feat(web): add card saved callback and shared bidder session`.

### Task D5: BidForm and page integration

**Files:** Create `BidForm.svelte`, `BidForm.spec.ts`; modify `[auctionId]/+page.svelte`, `auction-page.spec.ts`.

**Interfaces:**
- Consumes: D1-D4, `parseDollarsToCents`, `formatCents`, `GuestCardCapture`, `INPUT_CLASS`, `PRIMARY_BUTTON_CLASS`, `BANNER_*`.
- Props: `{ auction: PublicAuctionSummaryJson; phase: AuctionPhase; bidApi: BidApi; session: Pick<ReturnType<typeof createBrowserBidderSession>,'api'|'tokenStore'|'stripeLoader'>; memory: OwnBidMemory; onplaced: (response: PlaceBidResponse) => void; onrefresh: () => void }`.
- Page owns `standing` via `deriveBidStanding` on every update and passes `ownMatch` to `BidHistory` and `standing` to the banner.

- [ ] **Step 1: Failing specs**, one `describe` each: `when the phase is scheduled/closing/closed` (no form, no capture); `when no saved card` (capture shown, no amount field); `when the card is saved` (amount field prefilled with min next bid, hold disclosure rendered before the submit button in DOM order, button label "Place $X bid"); `when the amount is below the minimum / not a number / above maximum` (inline message, no request); `when submitting` (disabled, one request, token and amount passed); `when the bid succeeds` (`onplaced`, own bid stored, success status); each `BidErrorKind` outcome (`refresh` calls `onrefresh`, `needs_card` clears token and `cardReady` and shows capture, errors `role="alert"` and focused); `when outbid` (notice with released-hold copy, form usable with new minimum); `when the consent box is checked` (sends `TOS_VERSION`) and unchecked (field omitted).
- [ ] **Step 2: Run** -> FAIL. **Step 3: Implement.** **Step 4: Run** -> PASS.
- [ ] **Step 5: Commit** `feat(web): add bid form with hold disclosure`.

(Split inside D if it nears the cap: consent checkbox + `FALLBACK_CONSENT_LABEL` is the droppable last sub-step, ~60 lines.)

(Dev harness D6, untracked: extend mock `POST /auctions/:id/bids` (201 bumps leader and appends history; scripted 409 `already_leading`, 402 `card_declined`, 400 `bid_below_minimum` when amount < min; `POST /bidders/setup-intents` and `/bidders/tokens` mocks; Stripe key absent shows "Card payments are not configured", so screenshot the post-card state by pre-seeding `sessionStorage` `bidder-token` and `bidder-card-ready` via Playwright `addInitScript`). Screenshot at 1280 and 390: scheduled, open no bids, open + form, validation error, leading, outbid, closing, closed, reconnecting.)

---

## Self-review

- Spec coverage: routes (A4, B4), entry points (A5, B5), units (A1-A3, B1-B3, C1, D1-D5), polling and clock (B1, C1, C2), bid form, disclosure, error kinds, consent, own-bid/outbid (D1-D5), a11y and mobile (B3, B4, D5 acceptance via 390 px screenshots), edge cases (404 mid-session C1/C2, token expiry D5, storage fallback D3), size split (header). `/pay` and card replace are follow-ups, documented.
- Placeholders: tests list exact cases; implementation code deliberately left to the builder (planning stage does not write implementation).
- Type consistency: `PublicAuctionDetailJson`, `AuctionPhase`, `OwnBid`, `BidApi.placeBid` input, `PlaceBidResponse.minimumNextBidCents` (bid response name differs from `minNextBidCents` in detail; D5 maps it).
- Risk: slice B near cap; Stripe element cannot be exercised without a key, so Playwright covers the post-card state only.

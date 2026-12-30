# HYR-124 Bidder portal (my bids, proof received, raise dispute) - design

Date: 2026-12-29. Layers: backend (two read endpoints), shared contract, web. No schema change.

## Goal

Guest bidders (no account) can: see every auction they bid on with a clear standing; open an auction they won to see whether proof was received and approved; raise a dispute on an approved proof and follow it to resolution. Reachable from the nav and the auction page. Mobile first.

## Findings from the codebase

- Bidder auth is a JWT (`BidderTokenService`, HS256, `sub` = bidderId, `ver` = tokenVersion) sent in the `x-bidder-token` header. There is no Nest guard. Each usecase calls `tokens.verify(raw)`, loads the bidder, then `tokens.assertCurrent(verified, { id, tokenVersion })`. Failure is `UnauthorizedError('bidder_token_required')` (401). `RaiseDisputeUsecase` and `PlaceBidUsecase` each carry their own copy.
- Token minting: `POST /bidders/setup-intents` + `/tokens` (card flow) and `POST /bidders/recovery-requests` (202, always generic) + `/recovery-redemptions` (HYR-62). The emailed link is `${webBaseUrl}/bidder/recover?token=...`. Web stores the token in `sessionStorage` through `createBidderTokenStore` (expiry aware).
- Web gap: `BidderRecoverPanel` links "Request a new link" to `/dev/card`, a dev route. No production UI calls `requestRecovery`. The portal's signed-out state must host that form.
- `Bid.status`: LEADING, OUTBID, WITHDRAWN, WON, LOST, PAYMENT_FAILED. There is no REFUNDED bid status; a refund is `Auction.outcome = REFUNDED` on the won bid.
- `Auction.outcome`: PENDING, AWAITING_PROOF, PROOF_APPROVED, COMPLETED, REFUNDED, DISPUTED, FORFEITED_FEE, NO_SALE, PAYMENT_*.
- `SponsorshipProof` (1:1 with auction): `reviewStatus` PENDING/APPROVED/REJECTED, `mediaKind`, `submittedAt`, `reviewedAt`, `rejectionReason` (athlete/staff facing), `mediaKey`.
- Dispute rules (`RaiseDisputeUsecase`, HYR-19): caller must hold the WON bid; outcome in AWAITING_PROOF or PROOF_APPROVED; captured escrow row exists; no OPEN/ARBITRATION dispute. Errors: `auction_not_found` (404, also for non-winners), `dispute_not_eligible`, `dispute_already_open` (409), `reason_required`/validation (400, reason 1-1000 chars). Raise returns `{ disputeId, auctionId, status: 'OPEN' }`. The "window" is therefore the pre-payout outcome states, not a clock; the payout tick closes it by moving the auction to COMPLETED. `Dispute.status`: OPEN, ARBITRATION, RESOLVED_REFUND, RESOLVED_UPHELD. HYR-19 Q3 left bidder status reads to a follow-up; this ticket is that follow-up.
- Throttling: global `ThrottlerGuard` 60/min; routes override with `@Throttle({ default: { limit, ttl: 60_000 } })`. Bidder POSTs use 10/min. Auth-bearing responses use `Cache-Control: no-store`.
- Public auction API never exposes bidder ids, proofs or disputes (contract spec scans keys). The portal endpoints are separate and token-scoped, so that contract is untouched.
- CORS is `enableCors` with defaults (reflects requested headers), so a GET carrying `x-bidder-token` needs no change.
- Nav: `PUBLIC_LINKS` in `web/src/lib/shell/nav-model.ts` is shown in every mode. `/pay` belongs to HYR-125 and is not touched.

## Approaches considered

1. Extend `GET /public/auctions/:id` with optional token-scoped fields. Rejected: mixes cacheable public data with private data, breaks the "never expose proof or dispute" contract spec.
2. Two dedicated token-scoped endpoints under `/bidders/me/...` in a new `bidder-portal` module. Chosen.
3. Reuse per-resource endpoints (`GET /auctions/:id/disputes/mine`, proof endpoint, bids endpoint). Rejected: three round trips per page, three auth lookups, and the dispute-state mapping would be scattered.

## Backend design

New module `src/bidder-portal/` (imports `BidderTokenModule`, `PrismaModule`). Files: `bidder-portal.controller.ts`, `bidder-portal.service.ts`, `bidder-portal.db.ts`, `bidder-standing.ts` (pure), `bidder-portal-mapper.ts` (pure), `dto/bidder-auction-params.dto.ts`. Service has no ORM import; db is the only ORM file. List is a service method (read plus mapping, short passthrough). The detail combines auth, proof, dispute and eligibility rules, so it is a usecase `usecases/get-bidder-auction/` with its own `.usecase.db.ts` scoped to one query. Call direction controller -> service -> usecase -> usecase db. Authentication helper `authenticate(rawToken)` lives in the service for the list and is exposed to the usecase through a small `BidderAuthenticator` provider (service-level, uses `BidderPortalDb.findBidderAuth`). Duplication with raise-dispute is left as a follow-up ticket (extract shared authenticator); not retrofitted here to keep the diff off hardened code.

### GET /bidders/me/bids

Header `x-bidder-token`. Throttle 30/60s. `Cache-Control: no-store`.

Query: none (v1). Returns the bidder's auctions, one row per auction, newest `closeAt` first, capped at 100 auctions (`truncated: true` if more). Follow-up ticket for cursor pagination.

Collapsing: among the bidder's bids on an auction, excluding WITHDRAWN, pick the highest `amountCents` (ties: latest `placedAt`). Standing is derived from that bid.

```ts
type BidderStanding = 'leading' | 'pending_result' | 'outbid' | 'won' | 'lost' | 'refunded' | 'payment_failed';
type BidderProofState = 'none' | 'pending' | 'approved' | 'rejected';
type BidderDisputeState = 'disputed' | 'under_arbitration' | 'resolved_refunded' | 'resolved_upheld';

type BidderBidItem = {
  auctionId: string;
  zone: string;
  auctionStatus: 'SCHEDULED' | 'OPEN' | 'CLOSED';
  closeAt: string;
  athlete: { id: string; displayName: string };
  race: { id: string; name: string; date: string };
  myBidCents: number;
  currentBidCents: number | null;
  standing: BidderStanding;
  proofState: BidderProofState | null;      // null unless standing is won / refunded
  disputeState: BidderDisputeState | null;  // latest dispute for the auction, only for the winner
};
type BidderBidList = { items: BidderBidItem[]; truncated: boolean; serverNow: string };
```

### Standing mapping (pure `deriveStanding(bidStatus, auctionStatus, outcome)`)

| bid.status | auction | standing |
|---|---|---|
| LEADING | status != CLOSED | leading |
| LEADING | status CLOSED (settlement pending) | pending_result |
| OUTBID | any | outbid |
| WON | outcome REFUNDED (dispute refund) | refunded |
| WON | outcome FORFEITED_FEE (athlete missed proof deadline, bidder refunded) | refunded |
| WON | other | won |
| LOST | any | lost |
| PAYMENT_FAILED | any | payment_failed |
| WITHDRAWN | excluded from the list | - |

For a forfeited auction the proof state is `none` (no proof was submitted), the proof deadline is not returned and `canRaiseDispute` is false.

### GET /bidders/me/auctions/:auctionId

Throttle 60/60s, no-store. 404 `auction_not_found` when the bidder has no non-withdrawn bid on that auction (same code for unknown auction; no existence leak). Proof and dispute data are returned only when the bidder holds the WON bid.

```ts
type BidderAuctionDetail = {
  auctionId: string;
  zone: string;
  auctionStatus: 'SCHEDULED' | 'OPEN' | 'CLOSED';
  closeAt: string;
  athlete: { id: string; displayName: string };
  race: { id: string; name: string; location: string; date: string };
  standing: BidderStanding;
  currentBidCents: number | null;
  myBids: { amountCents: number; placedAt: string; status: 'LEADING'|'OUTBID'|'WON'|'LOST'|'PAYMENT_FAILED' }[]; // newest first, max 20
  proof: null | {
    state: BidderProofState;
    submittedAt: string | null;      // null when state is none
    reviewedAt: string | null;
    mediaKind: 'PHOTO' | 'VIDEO' | null;
    deadlineAt: string | null;       // Auction.proofDeadlineAt while awaiting proof
  };
  dispute: null | {
    state: BidderDisputeState;
    raisedAt: string;
    resolvedAt: string | null;
    canRaise: boolean;
  };
  canRaiseDispute: boolean;
  serverNow: string;
};
```

`proof` is null unless standing is won or refunded. `dispute` carries the latest dispute (by `createdAt`), null if none. Fields deliberately not exposed: `rejectionReason`, `resolutionNotes`, `reason` text, `mediaKey`, signed media URLs, escrow/Stripe ids, other bidders, commission/fees.

Dispute state mapping: OPEN -> disputed; ARBITRATION -> under_arbitration; RESOLVED_REFUND -> resolved_refunded; RESOLVED_UPHELD -> resolved_upheld.

`canRaiseDispute` (single server-side predicate, shared with the UI so the form never drifts from the API): bidder holds the WON bid AND `outcome === 'PROOF_APPROVED'` AND proof `reviewStatus === 'APPROVED'` AND no dispute in OPEN/ARBITRATION. This is deliberately stricter than the raise endpoint (which also allows AWAITING_PROOF), per the ticket AC "dispute on an approved proof". Widening is a one-line change plus copy (open question 2). After RESOLVED_UPHELD the auction returns to PROOF_APPROVED, so the predicate would allow a second dispute; the raise endpoint already allows that today. Open question 3.

Error codes: `bidder_token_required` (401), `auction_not_found` (404), validation 400 on bad id. snake_case; readable detail goes to the logger with ids at the throw site.

Branded types: `AuctionId`, `BidderId`, `BidId`, `DisputeId`, `Cents` cast only in the db files. The shared JSON contract uses plain strings/numbers (same as `shared/src/public-auction.ts`).

### Shared contract

`shared/src/bidder-portal.ts`: the JSON types above plus `BIDDER_STANDINGS`, `BIDDER_PROOF_STATES`, `BIDDER_DISPUTE_STATES` const arrays. A backend contract spec scans the response keys against a forbidden pattern (email, token, stripe, reason, resolution, mediaKey, rejection, commission) and asserts the key sets equal the shared type.

## Web design

Token handling stays client-side (sessionStorage), so portal pages are CSR: `+page.ts` with `export const ssr = false`, data fetched in `onMount` through a `BidderPortalApi` that sends `x-bidder-token`. No cookies, no server load.

Routes (none under `/pay`):
- `/bidder/bids` My bids list.
- `/bidder/bids/[auctionId]` result detail with proof, dispute, form.
- `/bidder/recover` unchanged except the signed-in message links to `/bidder/bids` and "Request a new link" points to `/bidder/bids`.

Gate states for both pages (one `BidderGate` wrapper component): `loading` (skeleton, `aria-busy`), `signed_out` (explains, email form calling `requestRecovery`, shows the generic "check your email" confirmation on 202), `error` (retry button, copy by status incl. 429), `empty` (list only: "No bids yet" with link to `/auctions`), `ready`. A 401 from the portal API clears the token store and moves to `signed_out` with "Your session expired".

Components in `web/src/lib/bidder-portal/`: `bidder-portal-api.ts`, `portal-errors.ts`, `standing-copy.ts` (standing, proof, dispute state -> label, tone badge class, one-line explanation), `BidderGate.svelte`, `RecoveryRequestForm.svelte`, `BidRow.svelte` (list card, whole row is one link, 44px target), `ProofStatus.svelte`, `DisputeSection.svelte` (state timeline text + form when `canRaiseDispute`), `DisputeForm.svelte`, `dispute-api.ts`.

Tone mapping uses existing badge tokens from `ui-classes.ts`: leading/won/resolved_refunded success; outbid/lost/pending_result/disputed/under_arbitration warn or neutral; payment_failed danger. Never colour alone: every badge has a text label.

Dispute form: textarea (label, hint, `maxlength=1000`, live counter, `aria-describedby` for hint and error), trims, disables submit while blank or pending, double submit guard. Copy explains the effect before submitting ("Raising a dispute pauses payout to the athlete while staff review. Describe what went wrong."). Errors mapped: `dispute_already_open`/`dispute_not_eligible`/`auction_not_found` -> refetch the detail and show the new state; `reason_required`/`validation_failed` inline; `bidder_token_required` -> signed_out; 429 -> wait message; network -> retry. Success: refetch detail, move focus to the dispute status region (`role="status"`). Mobile: single column, sticky nothing, inputs `text-base` to avoid iOS zoom, buttons `min-h-11`.

Entry points: new nav link "My bids" in `PUBLIC_LINKS` (all modes, active on `/bidder/bids` prefix); auction page shows a "View my bids" link under the bid form when the browser session holds a token or an own bid; recover panel link. Auction page edit is a few lines only.

## Out of scope / follow-ups (own tickets)

- Cursor pagination of the list (v1 cap 100 auctions).
- Extract shared `BidderAuthenticator` and adopt it in raise-dispute and place-bid.
- Showing proof media to the bidder (signed URL) - open question 1.
- Dispute notifications (email on state change).
- Bidder-facing resolution note.
- Cross-device "remember me" / longer sessions.

## Open product questions

1. Should the bidder see the proof media itself (photo/video) once approved? Today only status is shown. Recommendation: yes, as a follow-up with a short-lived signed URL (approved proofs only).
2. Should the dispute form also be offered while the proof is still AWAITING_PROOF (backend allows it)? Recommendation: no for v1 per AC.
3. After RESOLVED_UPHELD may the bidder dispute again? Backend permits it today; UI mirrors the backend. Recommendation: keep, add a staff-visible count later if abused.
4. Show the staff resolution note to the bidder on resolved disputes? Not exposed now (notes are internal free text).
5. Bidder sessions are sessionStorage only (lost on tab close). Is a longer-lived session wanted for the portal?

## Testing

Backend unit: `deriveStanding` per table row, mapper (collapse rule, tie-break, WITHDRAWN excluded, null proof for non-winners), service per condition (invalid, stale and missing token, unknown bidder), usecase per condition (non-winner -> 404, proof states, dispute state mapping, `canRaiseDispute` truth table), controller metadata spec (throttle limits, `no-store`), contract spec. Int spec against Postgres: two bidders, another bidder's data never returned, ordering, cap.
Web unit/component (vitest + testing-library like the rest): api client (header, error codes), standing-copy, BidRow, ProofStatus, DisputeSection (each state), DisputeForm (validation, error mapping, success), BidderGate states, both pages, nav-model.

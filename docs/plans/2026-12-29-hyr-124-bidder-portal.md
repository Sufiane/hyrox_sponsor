# HYR-124 Bidder Portal Implementation Plan

> For agentic workers: use `superpowers:subagent-driven-development` or `superpowers:executing-plans`. Steps use checkbox syntax. Test first (TDD), implement, run the slice's tests, stage the changes and stop (do not commit; the user reviews with `/crit` first). Conventional commit titles are given per slice for when the user approves.

Spec: `docs/specs/2026-12-29-hyr-124-bidder-portal-design.md` (contains the frozen API contract; read it first).
Conventions for every task: hexagonal service/db split (no ORM import in services), usecase folder only where noted, explicit return types, branded ids and `Cents` cast only in db files, snake_case error codes with readable detail in the class `Logger`, no barrels, no comments unless a non-obvious why, no single-letter names, blank line before `if/for/return/throw`, numeric separators on 5+ digit literals, `readonly` constructor properties, nested `describe` per condition with short `it` titles, no `!!`. Web: tokens from `web/src/lib/ui/ui-classes.ts`, no `/pay` files (HYR-125). No new dependencies.

## Proposed ticket split (read first)

Total estimate about 2,350 lines including tests and docs, over the ~800 cap and spanning backend and web. Split into five slices, one layer each, one actor (bidder).

| Slice | Ticket title | Layer | Est. lines | Depends on | Conventional title |
|---|---|---|---|---|---|
| C0 | Bidder portal contract and docs | shared + docs | ~150 | none | `feat(shared): add bidder portal contract` |
| B1 | Bidder my-bids list endpoint and authenticator | backend | ~520 | C0 | `feat(bidders): add my bids endpoint` |
| B2 | Bidder auction result detail (proof, dispute, canRaise) | backend | ~560 | B1 | `feat(bidders): add bidder auction result endpoint` |
| W1 | Portal shell: api client, gate, my bids list, recovery request, nav and links | web | ~700 | C0 | `feat(web): add bidder my bids page` |
| W2 | Auction result detail, proof status, dispute form | web | ~750 | C0, W1 | `feat(web): add bidder result detail and dispute form` |
| FU | Follow-ups (own tickets, not in this plan): list pagination; shared `BidderAuthenticator` adopted by raise-dispute and place-bid; proof media for bidder; dispute notifications; bidder-facing resolution note | | | | |

Dispatch: `backend-builder` takes B1 then B2 (same module, sequential to avoid merge conflicts). `frontend-builder` takes W1 then W2 in parallel with the backend, built against the frozen contract in C0 using a mock API (fixtures in `web/src/lib/bidder-portal/portal-fixtures.ts`). Backend and web split cleanly; only C0 must merge first. Branch names: `hyr-124` for C0 and docs, then `hyr-124-b1`, `hyr-124-b2`, `hyr-124-w1`, `hyr-124-w2` (branch for a Linear ticket is the lowercase key, zero padded to two digits; rename before pushing, never after the PR exists). Move the Linear ticket to In Progress on start, In Review only when staged and ready for `/crit`.

## Contract (frozen, see spec for full types)

- `GET /bidders/me/bids` header `x-bidder-token` -> `BidderBidList { items: BidderBidItem[]; truncated; serverNow }`.
- `GET /bidders/me/auctions/:auctionId` -> `BidderAuctionDetail`.
- Existing `POST /auctions/:auctionId/disputes` body `{ reason }` (1-1000) header `x-bidder-token` -> 201 `{ disputeId, auctionId, status: 'OPEN' }`.
- Errors (`{ message: code }` shape as elsewhere): 401 `bidder_token_required`, 404 `auction_not_found`, 409 `dispute_already_open` | `dispute_not_eligible`, 400 validation, 429 throttled.
- Enums: standing `leading | pending_result | outbid | won | lost | refunded | payment_failed`; proof `none | pending | approved | rejected`; dispute `disputed | under_arbitration | resolved_refunded | resolved_upheld`.

---

## Slice C0 - contract (shared)

### Task C0.1 Shared types
Files: create `shared/src/bidder-portal.ts`, `shared/src/bidder-portal.spec.ts`.
- [ ] Test: const arrays `BIDDER_STANDINGS`, `BIDDER_PROOF_STATES`, `BIDDER_DISPUTE_STATES` contain exactly the enum values above (guards drift).
- [ ] Implement the JSON types (`BidderBidItemJson`, `BidderBidListJson`, `BidderAuctionDetailJson`, nested proof/dispute/myBids) per spec, plus the const arrays. Follow `shared/src/public-auction.ts` style.
- [ ] Verify `shared` package exports resolve (same export map pattern as `public-auction`); add the export entry if the package uses an explicit map.

---

## Slice B1 - backend list endpoint

Files (all under `src/bidder-portal/`): `bidder-portal.module.ts`, `bidder-portal.controller.ts`, `bidder-portal.service.ts`, `bidder-portal.db.ts`, `bidder-authenticator.ts`, `bidder-standing.ts`, `bidder-portal-mapper.ts`, `dto/bidder-auction-params.dto.ts` (created in B2), specs next to each. Register the module in `src/app.module.ts`.

### Task B1.1 Standing derivation (pure)
- [ ] Test `bidder-standing.spec.ts`: one `describe` per table row of the spec (LEADING open/scheduled -> leading, LEADING closed -> pending_result, OUTBID, WON + REFUNDED -> refunded, WON other, LOST, PAYMENT_FAILED).
- [ ] Implement `deriveStanding(bidStatus, auctionStatus, outcome): BidderStanding`. WITHDRAWN is never passed (db filters it); return type excludes it.

### Task B1.2 Bid collapsing and mapper (pure)
- [ ] Test `bidder-portal-mapper.spec.ts`: highest amount wins; tie goes to latest `placedAt`; WITHDRAWN excluded; one row per auction; ordered by `closeAt` desc; `proofState`/`disputeState` null unless standing is won/refunded; proof state mapping (no row -> none, PENDING -> pending, APPROVED -> approved, REJECTED -> rejected); dispute status mapping; `truncated` flag at the 100 cap.
- [ ] Implement `collapseBids`, `toBidderBidItem`, `toDisputeState`, `toProofState`. Dates to ISO strings; `currentBidCents` from the auction's leading/won bid amount.

### Task B1.3 Db
- [ ] Test `bidder-portal.db.spec.ts` (mocked Prisma): `findBidderAuth(id)` returns branded `{ id, tokenVersion }` or null; `listBidderAuctionRows(bidderId, limit)` queries bids where `bidderId` and status != WITHDRAWN, selects only fields the mapper needs (auction status/outcome/closeAt/zone, athlete id and name, race id/name/date, leading amount, proof reviewStatus, latest dispute status), and takes `limit + 1` auctions' worth of rows.
- [ ] Implement `BidderPortalDb` (only ORM file). Cast ids and `Cents` here only. Select only `athlete.name` (displayName source is the same one public auctions use, reuse its helper if exported; do not select email).
- [ ] Int spec `bidder-portal.db.int.spec.ts`: two bidders on the same auction see only their own rows; WITHDRAWN excluded; cap.

### Task B1.4 Authenticator and service
- [ ] Test `bidder-authenticator.spec.ts`: missing/blank token, bad signature, unknown bidder, stale `tokenVersion` each -> `UnauthorizedError('bidder_token_required')` (logs warn with bidder id); valid -> `BidderId`.
- [ ] Implement `BidderAuthenticator.authenticate(rawToken): Promise<BidderId>` using `BidderTokenService.verify`, `db.findBidderAuth`, `assertCurrent`.
- [ ] Test `bidder-portal.service.spec.ts`: `listBids(token)` authenticates first (db untouched when auth fails); returns mapped list with `serverNow` from injected clock.
- [ ] Implement `BidderPortalService.listBids`.

### Task B1.5 Controller, module, contract
- [ ] Test `bidder-portal.controller.spec.ts`: `GET /bidders/me/bids` passes the header through; reflect metadata for `@Throttle` 30/60_000 and `Cache-Control: no-store`.
- [ ] Implement controller `@Controller('bidders/me')` with `@Get('bids')`; module imports `BidderTokenModule`, provides service/db/authenticator; wire in `app.module.ts`.
- [ ] Test `bidder-portal.contract.spec.ts`: response keys equal the shared `BidderBidListJson` keys and match no forbidden pattern (email, token, stripe, reason, resolution, mediaKey, rejection, commission, bidderId).
- [ ] Add endpoint lines to `README.md` API section.
- [ ] Run `npm run lint`, typecheck and the unit specs; stage; stop.

---

## Slice B2 - backend detail endpoint

Files: `src/bidder-portal/usecases/get-bidder-auction/{get-bidder-auction.module.ts, get-bidder-auction.usecase.ts, get-bidder-auction.usecase.db.ts, get-bidder-auction-input.ts, ...specs}`, `dto/bidder-auction-params.dto.ts`; extend controller and service.

### Task B2.1 Eligibility rule (pure)
- [ ] Test `can-raise-dispute.spec.ts`, one `describe` per condition: not winner -> false; outcome AWAITING_PROOF -> false; PROOF_APPROVED + proof APPROVED + no open dispute -> true; open dispute -> false; ARBITRATION -> false; RESOLVED_* only -> true; outcome DISPUTED/COMPLETED/REFUNDED -> false; proof PENDING with PROOF_APPROVED outcome (inconsistent) -> false.
- [ ] Implement `canRaiseDispute(input): boolean` in `src/bidder-portal/usecases/get-bidder-auction/can-raise-dispute.ts`.

### Task B2.2 Usecase db
- [ ] Test `get-bidder-auction.usecase.db.spec.ts` (mocked Prisma) and int spec: one query returns auction (status, outcome, closeAt, zone, proofDeadlineAt), athlete id/name, race fields, bidder's own bids (non-withdrawn, newest first, take 20), the WON bid's bidder id, leading amount, proof row (reviewStatus, submittedAt, reviewedAt, mediaKind), latest dispute (status, createdAt, resolvedAt). Does not select `rejectionReason`, `reason`, `resolutionNotes`, `mediaKey`.
- [ ] Implement `GetBidderAuctionUsecaseDb`. Only the one finder; own narrow class (no sharing with `BidderPortalDb`).

### Task B2.3 Usecase
- [ ] Test per condition: no bids by this bidder -> `NotFoundError('auction_not_found')` (warn log with ids); non-winner gets `proof: null`, `dispute: null`, `canRaiseDispute: false`; winner with proof none/pending/approved/rejected; each dispute status maps to the state; `proof.deadlineAt` only while awaiting proof; `myBids` ordering; authentication runs first.
- [ ] Implement `GetBidderAuctionUsecase.execute({ auctionId, bidderToken })` using `BidderAuthenticator` and mapping helpers from B1. Service `getAuction` is a thin delegate.

### Task B2.4 Controller, contract
- [ ] DTO spec and `BidderAuctionParamsDto` (`auctionId` validated like `PublicAuctionParamsDto`).
- [ ] Controller `@Get('auctions/:auctionId')`, throttle 60/60_000, `no-store`; controller spec for header and metadata.
- [ ] Contract spec: key set equals `BidderAuctionDetailJson`, forbidden pattern scan passes for winner and non-winner payloads.
- [ ] README endpoint line; lint, typecheck, unit and int specs; stage; stop.

---

## Slice W1 - web portal shell and my bids

Files under `web/src/lib/bidder-portal/` and `web/src/routes/bidder/bids/`.

### Task W1.1 API client and errors
- [ ] Test `bidder-portal-api.spec.ts`: GET list sends `x-bidder-token`; null token short-circuits to `{ ok:false, status:401, code:'bidder_token_required' }` without fetching; error code parsed from body; network failure -> `request_failed`.
- [ ] Implement `bidder-portal-api.ts` (`createBidderPortalApi(baseUrl, fetch)` using `sendJson`), `portal-fixtures.ts` (typed fixtures from the shared types for tests and for building against the mock).
- [ ] Test and implement `portal-errors.ts` (`portalErrorMessage(code, status)`, 429 copy, unknown fallback, same style as `bidder-errors.ts`).

### Task W1.2 Presentation helpers
- [ ] Test `standing-copy.spec.ts`: every standing/proof/dispute state has label, tone and explanation; exhaustive over the shared const arrays (fails when a state is added).
- [ ] Implement `standing-copy.ts` returning `{ label, badgeClass, hint }` using `BADGE_*` tokens.

### Task W1.3 Gate and recovery request
- [ ] Test `RecoveryRequestForm.spec.ts`: email validation message, submit calls `requestRecovery`, generic confirmation on success (same text regardless of address), 429 message, double submit guard, `aria-live`.
- [ ] Implement `RecoveryRequestForm.svelte` using `createBidderApi(...).requestRecovery`.
- [ ] Test `BidderGate.spec.ts` per state: loading (`aria-busy`), signed_out (shows form, "session expired" variant), error (retry), empty slot, ready slot; 401 from the loader clears the token store.
- [ ] Implement `BidderGate.svelte` and a small `bidder-portal-state.ts` reducer/loader (`load(tokenStore, fetcher) -> state`), unit tested.

### Task W1.4 My bids page
- [ ] Test `BidRow.spec.ts`: shows zone label (`BODY_ZONE_LABELS`), athlete, race, my bid vs current bid, standing badge text, proof/dispute chips when present, link href `/bidder/bids/{auctionId}`, link is one tab stop, `min-h-11`.
- [ ] Implement `BidRow.svelte` and `format-cents` reuse from `lib/auctions/format-cents.ts`.
- [ ] Test `bids-page.spec.ts` (route): loading, empty (link to `/auctions`), list, truncated notice, error + retry, signed-out; refresh button refetches.
- [ ] Implement `routes/bidder/bids/+page.svelte` and `+page.ts` (`export const ssr = false`), title and `<meta name="referrer" content="no-referrer">`.

### Task W1.5 Entry points
- [ ] Update `nav-model.spec.ts` then `nav-model.ts`: add `{ href: '/bidder/bids', label: 'My bids' }` to `PUBLIC_LINKS`; verify active state and the SiteHeader spec still passes (mobile menu included).
- [ ] `BidderRecoverPanel.svelte`: signed-in state adds a "View my bids" link; both "Request a new link" hrefs point to `/bidder/bids` (update spec). No change to `/dev/card` route itself.
- [ ] Auction page `routes/auctions/[auctionId]/+page.svelte`: add a "View my bids" link below the bid form when `session.tokenStore.get() != null` after mount (update `auction-page.spec.ts`).
- [ ] Run web lint, `svelte-check`, vitest; stage; stop.

---

## Slice W2 - result detail and dispute form

Files under `web/src/lib/bidder-portal/` and `web/src/routes/bidder/bids/[auctionId]/`.

### Task W2.1 API
- [ ] Extend `bidder-portal-api.ts` + spec: `getAuction(auctionId, token)`.
- [ ] Test and implement `dispute-api.ts`: `raiseDispute(auctionId, reason, token)` POST `/auctions/:id/disputes`; trims; returns `{ disputeId, auctionId, status }`.
- [ ] Test and implement `dispute-errors.ts`: code -> outcome `{ kind: 'refetch' | 'inline' | 'signed_out' | 'retry', message }` for `dispute_already_open`, `dispute_not_eligible`, `auction_not_found`, `reason_required`, `validation_failed`, `bidder_token_required`, 429, `request_failed`.

### Task W2.2 Display components
- [ ] Test and implement `ProofStatus.svelte` per proof state (none: "Waiting for the athlete to submit proof" with deadline; pending: "Proof received, under review"; approved; rejected: "Athlete is resubmitting"), no media shown.
- [ ] Test and implement `DisputeSection.svelte`: per dispute state (disputed, under_arbitration, resolved_refunded, resolved_upheld) text with dates, `role="status"` region that receives focus after a successful raise, shows `DisputeForm` only when `canRaiseDispute`, and a one-line reason when unavailable (no proof yet, already open, closed).
- [ ] Test and implement `AuctionResultSummary.svelte` (standing badge, my bids list, current price, link back to public auction page `/auctions/{id}`).

### Task W2.3 Dispute form
- [ ] Test `DisputeForm.spec.ts`: label and hint associated, counter, `maxlength=1000`, submit disabled when blank or pending, blank-after-trim inline error, success emits `onraised`, each error kind from `dispute-errors` (refetch calls `onrefresh`; signed_out calls `onsignedout`; inline shows `role="alert"`), double submit guard.
- [ ] Implement `DisputeForm.svelte` (`text-base` input on mobile, `min-h-11` button, `SECONDARY/PRIMARY` classes, effect-explaining copy).

### Task W2.4 Page
- [ ] Test `result-page.spec.ts`: loading, 404 -> not-found state with link to my bids, ready for winner with each proof/dispute combination, non-winner sees only standing and bids, success path refetches and shows `disputed`, error + retry, signed-out.
- [ ] Implement `routes/bidder/bids/[auctionId]/+page.svelte`, `+page.ts` (`ssr = false`), breadcrumbs (`Breadcrumbs.svelte`: My bids > zone).
- [ ] Manual check at 360px width and keyboard-only pass; run web lint, `svelte-check`, vitest; stage; stop. Suggest `/show-me` only if the diff reads as structural.

---

## Self-review notes

- Spec coverage: list (B1/W1), result detail with proof (B2/W2), dispute raise and states (B2/W2), entry points (W1.5), empty/loading/error (W1.3), token auth (B1.4), rate limiting (B1.5/B2.4).
- Type consistency: contract names are the shared types in C0; both layers import or mirror them and contract specs pin the key sets.
- Risk: `canRaiseDispute` is stricter than the raise endpoint (documented, open question 2). No schema change. Raise endpoint untouched.

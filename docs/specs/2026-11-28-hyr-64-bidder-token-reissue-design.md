# HYR-64: Reissue the bidder token after card save - Design Spec

Status: APPROVED 2026-11-28 (user accepted all section 9 recommendations; PR split: docs, A+B merged, C, D). Date: 2026-11-28. Linear: HYR-64 (branch `hyr-64`, based on `origin/main`).
Plan: `docs/plans/2026-11-28-hyr-64-bidder-token-reissue.md`.
Depends on (all on main): HYR-58 (gateway, `StripeSetupIntentId`), HYR-59 (`BidderTokenService`, `X-Bidder-Token`, `token_version`), HYR-60 (`SyncPaymentMethodUsecase`, version trigger), HYR-61 (`GuestCardCapture`, `/dev/card`). Unblocks: public exposure of bidding after HYR-11 (D2 in `docs/specs/2026-11-27-hyr-11-bid-authorization-hold-design.md`, branch `hyr-11-c1`). Related: HYR-62 (magic-link reissue, not built, not the fix here).

## 1. Problem

`POST /bidders/setup-intents` issues a token with `ver = bidders.token_version` (0 for a new bidder). When the card is saved, the HYR-60 sync writes the card and bumps `token_version` to 1 (explicit increment + `bidders_bump_token_version` trigger). The owner's token still says `ver: 0`:

- HYR-11 (`hyr-11-c1`) rejects it on bids (`401 bidder_token_required`).
- `POST /bidders/setup-intents` rejects it too (a carded bidder needs a token with the current version).

So nobody who saved a card through the normal flow can bid. The version check itself must stay: it is what kills a squatter's pre-card token when the real owner saves a card (HYR-59 Q15).

## 2. Context (what exists on main)

- `BidderTokenService` (`src/bidders/bidder-token.service.ts`): `issue(id, tokenVersion)`, `verify(raw)` -> `{ bidderId, tokenVersion }` or `UnauthorizedException('bidder_token_required')`. JWT HS256, `aud = hyrox-bidder`, TTL `BIDDER_TOKEN_TTL_SECONDS` (24 h). No `assertCurrent` on main (it lives on `hyr-11-c1`).
- `CreatePaymentSetupUsecase`: token gate only when the bidder has a card; creates the Stripe customer lazily, creates a setup intent, re-reads, issues a token with the current version.
- `SyncPaymentMethodUsecase.execute({ setupIntentId, customerId, paymentMethodId })`: idempotent, first write wins (`WHERE default_payment_method_id IS NULL`), checks the payment method's owning customer, bumps the version in the same UPDATE. Outcomes `saved | already_saved | ignored_existing_card | unknown_customer | invalid_card_data | customer_mismatch`. Exported by `SyncPaymentMethodModule`. Called today only by `SetupIntentSucceededHandler` via `BidderService.syncPaymentMethod`.
- `StripeGateway` has `createSetupIntent` and `retrievePaymentMethod`, no `retrieveSetupIntent`. Brands are built in `StripeAdapter` with validating constructors.
- Web: `GuestCardCapture.svelte` keeps `clientSecret` from the setup call, saves the card with `createPaymentMethod` + `confirmCardSetup`, then shows `saved`. The token store keeps the (now stale) v0 token.
- Stripe client secret format: `seti_<id>_secret_<secret>`. The setup intent id is its prefix. Stripe returns `client_secret` when the intent is retrieved with the secret key.

## 3. Who can prove what

| Party | Has | Must get a new token? |
|---|---|---|
| Owner who completed setup intent S | v0 token for bidder B, `client_secret` of S (in page memory), S succeeded with pm P, P is B's saved card | Yes |
| Squatter who called setup earlier with the owner's email, never confirmed | v0 token for B, own setup intent S' (unconfirmed) | No |
| Squatter who confirmed S' after the owner's card won | v0 token for B, S' succeeded with pm P' != saved card | No |
| Squatter who confirmed S' before the owner | Squatter's card is the saved card (first write wins). Accepted HYR-59 risk, unchanged | (gets the token; owner is locked out, same as today) |
| Anyone who learned a setup intent id from logs/dashboard | `seti_...` id only (we log ids, never client secrets) | No |
| Stale-token holder who learns nothing else | v0 token | No |

Conclusion: the proof is "I hold the client secret of a succeeded setup intent on this bidder's Stripe customer, and its payment method is the bidder's saved card". The old token is a cheap first gate and binds the request to one bidder before any Stripe call.

## 4. Approaches considered

| Option | Summary | Verdict |
|---|---|---|
| A (recommended) | `POST /bidders/tokens`: old token + setup intent client secret. Server retrieves the intent from Stripe, verifies secret, customer, status, card; if the webhook has not landed yet, runs the same idempotent sync inline; issues a token with the current version. | Only the party who completed the intent passes. No polling, works if the webhook is late or not subscribed (local dev). |
| B | Same exchange, but no inline sync: `409 card_not_synced` until the webhook lands, client retries with backoff. | Simpler server, but UX depends on webhook latency, and local dev without `stripe listen` never succeeds. Client grows retry logic. |
| C | Setup endpoint pre-issues a token with `ver = current + 1`. | Rejected: the squatter gets the same pre-bumped token. Reopens Q15. |
| D | HYR-62 magic link. | Rejected by the ticket: email round trip right after adding a card. |
| E | Accept seti id instead of client secret (ticket's wording). | Weaker: seti ids appear in our logs (`SyncPaymentMethodUsecase` logs them) and the Stripe dashboard. The client already holds the secret, so asking for it costs nothing. |

## 5. Decisions

| # | Question | Decision | Why / alternative |
|---|---|---|---|
| D1 | Proof of completion | Client sends the setup intent `client_secret`. Server derives the id (prefix before `_secret_`), retrieves the intent, compares the stored `client_secret` with the input in constant time (`crypto.timingSafeEqual`, length mismatch -> false). | Proof of possession, never logged by us. Option E (id only) is what the ticket suggests; strictly weaker for zero client cost. |
| D2 | Old token required? | Yes, `X-Bidder-Token` required. Signature, audience, issuer and expiry must verify and `sub` must be the bidder. Upgrade-only: after the inline sync and re-read, the presented `ver` must be strictly lower than the row's `token_version`, otherwise `401 bidder_token_required`. | Binds the request to one bidder before any Stripe call (rejects garbage for free, like HYR-59's ordering). The stale version is expected; the setup-intent proof replaces the equality check. Requiring it to be lower stops a reissued token from being fed back in to mint fresh 24 h tokens indefinitely, and keeps any future revocation bump effective. The comparison uses the row read after the sync, since before it both versions are 0. Bids and setup still compare `ver` for equality. |
| D3 | Checks, in order | 1 verify token; 2 bidder row exists and has `stripeCustomerId`; 3 retrieve intent (unknown id -> reject); 4 secret matches; 5 intent customer = bidder customer; 6 intent is card-only; 7 status `succeeded` and `payment_method` set; 8 sync if bidder has no card; 9 re-read; 10 saved card = intent's pm and presented `ver` < row `token_version`; 11 issue with current `token_version`. | Cheapest and identity checks first; Stripe called only for a valid token of an existing customer. |
| D4 | Webhook not landed yet | Inline sync: when the bidder has no card, call `SyncPaymentMethodUsecase.execute({ setupIntentId, customerId, paymentMethodId })` with data read from Stripe, then re-read the row. If the bidder already has a card, skip the sync. | The sync is idempotent and first-write-wins, so running it from the endpoint and later from the webhook is safe (webhook then sees `already_saved`). Data comes from Stripe with our secret key, the same source the webhook trusts, so no new capability. Side effect: a later confirmer can be synced before an earlier confirmer's webhook lands; this only shifts the already-accepted first-write-wins race by webhook latency (section 7). Alternative: option B. |
| D5 | Usecase composition | New usecase `reissue-bidder-token` injects `SyncPaymentMethodUsecase` (sibling usecase, exported by its module). | Call direction stays one-way (controller -> service -> usecase); a usecase never calls back into `BidderService`. Using a sibling usecase avoids duplicating the sync's write rules. Flagged in section 9 because the usecase-layer rule does not say anything about sibling calls yet. Alternative: `BidderService` orchestrates both usecases, which needs the intent data to round-trip through the service. |
| D6 | Route and contract | `POST /bidders/tokens`, header `X-Bidder-Token` (old), body `{ "setupIntentClientSecret": string }`. `201 { bidderToken, bidderTokenExpiresAt }` (ISO), `Cache-Control: no-store`. | Resource-style next to `setup-intents`. Same response field names as the setup response so the web token store is unchanged. |
| D7 | DTO | `@IsString @MaxLength(255) @Matches(/^seti_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/)`. Unknown fields -> `400 validation_failed` (global pipe). | Shape errors are 400, not 401; they reveal nothing about any bidder. |
| D8 | Error codes | `401 bidder_token_required` for every ownership failure (token, missing bidder or customer, unknown intent, secret mismatch, foreign customer, not card-only, saved card is a different pm). `409 setup_intent_not_succeeded` when the intent is not `succeeded` or has no pm. `409 card_not_saved` when after sync the bidder still has no card (`invalid_card_data` / `customer_mismatch`). `400 validation_failed`, `429`, `502 stripe_unavailable` / `stripe_misconfigured`. Detail goes to a `warn` log (ids only). | Same single 401 code as HYR-59 Q8; the 409s only surface after the caller has proven the secret, so they leak nothing to a third party. `StripeRejectedError` from the retrieve is caught and turned into 401 (otherwise 422 would be an "intent exists" oracle). |
| D9 | Replay | Not single-use, but upgrade-only. The same old (stale-version) token + secret can be exchanged again until the old token expires (24 h) or the saved card changes. A reissued token carries the current version and cannot be re-exchanged (D2). | Lets the client retry after a lost response: it still holds the old token. Bounded by the old token's TTL and by the pm check; no chain of renewals past it. A single-use table buys nothing: whoever can replay already holds the material that produced the first new token. |
| D10 | Gateway | New port method `retrieveSetupIntent(id: StripeSetupIntentId): Promise<SetupIntentSnapshot>`, `SetupIntentSnapshot = { id, clientSecret, status: SetupIntentStatus, customerId: StripeCustomerId \| null, paymentMethodId: StripePaymentMethodId \| null, paymentMethodTypes: readonly string[] }`. Adapter brands ids via validating constructors, handles expanded `customer` / `payment_method` objects, throws `StripeUnavailableError` when `client_secret` is null (same as `createSetupIntent`). | Branding at the adapter boundary (repo rule). |
| D11 | Client secret parsing | Pure helper `setupIntentIdFromClientSecret(secret: string): StripeSetupIntentId` in `src/common/stripe-ids.ts`, throws `InvalidValueError('stripe_setup_intent_client_secret_invalid')`. | Reuses `stripeSetupIntentId`. DTO already rejects bad shapes; helper is the domain-side guard. |
| D12 | Throttle | `@Throttle({ default: { limit: 10, ttl: 60_000 } })`, local constant, same as setup. | Each call can cost two Stripe calls (retrieve intent, retrieve pm). |
| D13 | `BidderTokenService` | Unchanged. The usecase does its own `sub` comparison. | Avoids a conflict with `hyr-11-c1`, which adds `assertCurrent` and switches the service to `UnauthorizedError`. `assertCurrent` also checks the version, which is exactly what this endpoint must not do. Whichever of HYR-11 / HYR-64 merges second adapts the exception type in this usecase (one-line change). |
| D14 | Web | Required. After `saveCard` succeeds, `GuestCardCapture` calls the new endpoint with the stored token and `clientSecret`, stores the new token, then shows `saved`. | Without it the tab keeps a dead v0 token, and the fix is unreachable. Details in section 6.4. |

## 6. Design

### 6.1 Gateway (`src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`)

```ts
export type SetupIntentStatus =
  'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'canceled' | 'succeeded';

export type SetupIntentSnapshot = {
  id: StripeSetupIntentId;
  clientSecret: string;
  status: SetupIntentStatus;
  customerId: StripeCustomerId | null;
  paymentMethodId: StripePaymentMethodId | null;
  paymentMethodTypes: readonly string[];
};

abstract retrieveSetupIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot>;
```

Adapter: `this.call('retrieveSetupIntent', () => this.client.setupIntents.retrieve(id))`; `customer` and `payment_method` may be a string, an expanded object or null; null `client_secret` -> error log + `StripeUnavailableError`; malformed ids -> `brandReturnedId` (`StripeUnavailableError`). Never logs the client secret.

### 6.2 Usecase (`src/bidders/usecases/reissue-bidder-token/`)

Files: `reissue-bidder-token.usecase.ts`, `reissue-bidder-token.usecase.db.ts` (only Prisma importer, `findById(id: BidderId): Promise<Bidder | null>`), `reissue-bidder-token.module.ts` (imports `StripeModule`, `BidderTokenModule`, `SyncPaymentMethodModule`; provides usecase + db; exports usecase).

```
type ReissueBidderTokenInput = { bidderToken: string | undefined; setupIntentClientSecret: string }
type ReissueBidderTokenResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date }

execute(input):
  1. verified = tokens.verify(input.bidderToken)                    -> 401
  2. setupIntentId = setupIntentIdFromClientSecret(secret)           -> 400 (InvalidValueError)
  3. bidder = db.findById(verified.bidderId); null                    -> 401 (warn)
     bidder.stripeCustomerId null                                     -> 401 (warn)
     customerId = stripeCustomerId(bidder.stripeCustomerId)
  4. intent = gateway.retrieveSetupIntent(setupIntentId)
       StripeRejectedError                                            -> 401 (warn); other errors propagate (502)
  5. !secretsMatch(intent.clientSecret, secret)                       -> 401 (warn, no secret in log)
  6. intent.customerId !== customerId                                 -> 401 (warn)
  7. paymentMethodTypes not exactly ['card']                          -> 401 (error log)
  8. intent.status !== 'succeeded' or paymentMethodId null            -> 409 setup_intent_not_succeeded
  9. if bidder.defaultPaymentMethodId == null:
        outcome = syncPaymentMethod.execute({ setupIntentId, customerId, paymentMethodId })   (debug log outcome)
        current = db.findById(bidder.id); null                        -> 401 (warn)
     else current = bidder
 10. current.defaultPaymentMethodId == null                           -> 409 card_not_saved (error)
     current.defaultPaymentMethodId !== intent.paymentMethodId        -> 401 (warn: other card saved)
     verified.tokenVersion >= current.tokenVersion                    -> 401 (warn: ids + both versions; upgrade-only)
 11. issued = tokens.issue(bidderId, current.tokenVersion)
     log info "Reissued bidder token for <id> at version <v>"
     return { bidderToken: issued.token, bidderTokenExpiresAt: issued.expiresAt }
```

`secretsMatch` is a private method using `timingSafeEqual` on UTF-8 buffers after a length check. Exceptions: Nest `UnauthorizedException('bidder_token_required')` and `ConflictException(...)`, as in `CreatePaymentSetupUsecase` on main.

### 6.3 HTTP (`src/bidders/bidder.controller.ts`, `dto/reissue-bidder-token.dto.ts`, `bidder-token-response.ts`)

`BidderService.reissueToken(input)` is a one-line delegate. Controller: `@Post('tokens') @Throttle(TOKEN_REISSUE_LIMIT) @Header('Cache-Control', 'no-store')`, `@Headers('x-bidder-token')`, body DTO; maps the result with `toBidderTokenResponse` (`bidderTokenExpiresAt.toISOString()`).

### 6.4 Web (`web/src/lib/bidder/`)

- `bidder-api.ts`: `reissueToken(setupIntentClientSecret: string, token: string | null): Promise<ApiResult<BidderTokenResponse>>`, POST `${baseUrl}/bidders/tokens`, header `x-bidder-token` when the token is non-null.
- `GuestCardCapture.svelte`: new phases `finalizing` and `finalize_failed`.
  - `save()` success: set `savedCard`, `phase = 'finalizing'`, call `finalize()`.
  - `finalize()`: `api.reissueToken(clientSecret, tokenStore.get())`. ok -> `tokenStore.set(...)`, `phase = 'saved'`. `bidder_token_required` -> `token_required` (existing terminal message). `card_not_saved` -> `declined` with its error message (retry starts a new setup intent, like a card decline). Any other failure -> `finalize_failed` with message "Your card is saved, but we could not finish signing you in." and a "Try again" button that calls `finalize()` only (never a new setup intent).
  - No automatic polling (inline sync makes the first call deterministic).
- `bidder-errors.ts`: `setup_intent_not_succeeded`, `card_not_saved` messages.
- `/dev/card` page unchanged (component props unchanged).

## 7. Security notes and accepted risks

- Version check on bids and setup is untouched. The new endpoint only issues a token whose version equals the row's, and only to a caller who holds the secret of the intent that produced the saved card.
- Squatter with a stale v0 token: fails at step 4/5 without the owner's secret; with their own intent, fails at step 10 (or 8 if unconfirmed).
- Inline sync ordering: a squatter who confirms after the owner but calls `/bidders/tokens` before the owner's webhook lands could get their card saved first. Previously the squatter could win only by confirming first; now the window grows by webhook latency (seconds). Same accepted risk class as HYR-59 (unverified email, first write wins). Owner sees `token_required`.
- Old token + secret leak (XSS on the page) already yields the new token from the same storage; no added exposure.
- Upgrade-only: a reissued token cannot be exchanged again, so the exchange cannot extend a session past the original stale token's TTL.
- Throttle is per IP, in-memory per instance (same caveats as the setup endpoint).
- `401` vs `409` reveals intent state only after the secret check passes.

## 8. Testing

- `stripe.adapter.spec.ts` (`describe('retrieveSetupIntent')`): call args; snapshot with branded ids; expanded customer/pm; null customer/pm; null `client_secret` -> `StripeUnavailableError`; malformed id -> `StripeUnavailableError`; rejected -> `StripeRejectedError`.
- `stripe-ids.spec.ts`: `setupIntentIdFromClientSecret` valid; missing `_secret_`; empty id part; non-`seti_` prefix.
- `reissue-bidder-token.usecase.spec.ts` (mockDeep db/gateway/sync, real-ish token mock; nested `describe('when ...')`): each 401 branch (including a presented token already at or above the stored version) (and no Stripe call for token/bidder/customer failures); 409 not succeeded; bidder without card -> sync called with exact command then re-read; bidder with same card -> no sync; other card saved -> 401; sync leaves no card -> 409 `card_not_saved`; success issues with the re-read version; Stripe unavailable propagates; secret never appears in logs.
- `reissue-bidder-token.usecase.db.spec.ts`: query shape.
- `bidder.service.spec.ts`: delegate.
- `bidder.controller.spec.ts`: 201 shape + `no-store`; header and body wiring; bad secret shape -> 400; 11th call -> 429.
- `reissue-bidder-token.usecase.int.spec.ts` (throwaway Postgres, real token service, real sync usecase + db, fake gateway): webhook not landed -> card saved inline, `token_version` 1, new token has `ver: 1`, old v0 token still fails a version compare; webhook already landed -> no second bump; squatter's own succeeded intent after owner's card -> 401, row unchanged; replay with the old token returns a token with the same version, replay with the reissued token -> 401; concurrent webhook sync + reissue -> one bump.
- Web: `bidder-api.spec.ts` (`reissueToken` header, URL, body, error mapping); `bidder-errors.spec.ts` (new codes); `GuestCardCapture.spec.ts`: after save calls `reissueToken` with client secret and stored token, stores the new token, shows saved; 401 -> token_required; failure -> finalize_failed, retry calls only `reissueToken` (no second `createSetupIntent`).

## 9. Open questions for the user (recommendation in brackets)

1. Client secret instead of setup intent id as the proof [client secret; ticket says id].
2. Inline sync from the endpoint vs `409` + client retry [inline].
3. A usecase injecting a sibling usecase (`SyncPaymentMethodUsecase`) [allow; alternative is service orchestration].
4. Old token required, its version ignored [yes].
5. Exchange is replayable within the old token's TTL [accept]; upgrade-only, the reissued token cannot be re-exchanged (added in review).
6. Route `POST /bidders/tokens` [yes].

## 10. Size and split

Estimated ~1_250 changed lines including tests (excluding this spec + plan). Over the 800 cap and two layers (backend, web), one actor (public guest bidder). Split into stacked PRs:

| PR | Layer | Content | Est. lines | Depends on |
|---|---|---|---|---|
| docs | docs | spec + plan | ~1_500 | none |
| A | backend | `retrieveSetupIntent` port + adapter + spec; `setupIntentIdFromClientSecret` + spec | ~190 | none |
| B | backend | reissue usecase + db + module + unit/db/int specs, `BidderService.reissueToken` delegate + spec | ~600 | A |
| C | backend | DTO, controller route, response mapper + spec, controller spec, README section | ~220 | B |
| D | web | `reissueToken` client, `GuestCardCapture` finalize step, error messages, specs | ~250 | C (contract); can be built in parallel against a fake api, merges after C |

Decision: A and B ship as one PR (~790). B and C are split because together they exceed the cap. B has no HTTP caller until C (same trade-off HYR-59 accepted).

## 11. Follow-ups (own tickets)

- HYR-11: when it rebases onto main, switch this usecase's `UnauthorizedException` to `UnauthorizedError` if `hyr-11-c1`'s domain error lands; move the "no public exposure" launch gate from HYR-64 to "done".
- Web bid form (HYR-11 follow-up 5) reuses `GuestCardCapture` and inherits the reissue step.
- Usecase-layer rule: document whether sibling usecase calls are allowed (D5).
- HYR-62 still needed for guests who lose the tab or whose token expires.

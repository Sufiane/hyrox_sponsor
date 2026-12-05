# HYR-70: Recover from SCA authentication_required at close - Design Spec

Status: draft. Decisions marked "recommended" await user confirmation (section 9). Date: 2026-12-05. Linear: HYR-70 (branch `hyr-70`).
Plan: `docs/plans/2026-12-05-hyr-70-sca-recovery.md`.
Builds on: HYR-12 (settlement, `2026-12-01-hyr-12-auction-close-capture-design.md`, follow-ups 3 and 4), HYR-68 (notifier port, settlement messages), HYR-69 (runner-up fallback, `2026-12-03-hyr-69-runner-up-fallback-design.md`), HYR-59/64 (bidder token, JWT conventions).

Branch note: the `hyr-70` worktree is at the HYR-68 tip (`ae7035d`). HYR-69 lives on branch `hyr-69` (`723123c`) and is NOT in this worktree. This design is written against the HYR-69 shape (`RunnerUpFallback`, `BidStatus.PAYMENT_FAILED`, single-`WON` index, `notify(auctionId, bidId, outcome)`). `hyr-70` must be rebased onto `hyr-69` before any slice starts.

## 1. Problem

An off-session charge on a saved card can need 3-D Secure. Stripe answers with a card error `authentication_required` and a PaymentIntent that waits for a customer. Today the adapter folds it into `declined`, so settlement runs the HYR-69 fallback or ends `PAYMENT_FAILED`. The winner never gets a chance to authenticate, although the card is fine.

Where it happens: only the fresh-charge path (`chargeSavedCard`). Capturing an existing hold never needs SCA. The fresh path runs when the winner's hold lapsed (`capture_before`, about 7 days) or no hold exists. With US-only cards this is rare (HYR-11 risk list). See section 9, Q0.

## 2. Scope

In:

1. Detect `authentication_required` as its own outcome, separate from declines.
2. A new auction state that waits for the bidder, with a deadline.
3. An emailed link that opens a public web page where the bidder confirms the payment on-session (Stripe `confirmCardPayment`).
4. A resolver in the lifecycle tick: success -> money collected (`AWAITING_PROOF`); deadline passed -> fail path (HYR-69 fallback or terminal `PAYMENT_FAILED`).
5. One new notification (link) and reuse of the existing failure and paid messages.
6. Decision on a soft-decline retry schedule (section 4, D10).

Out (own tickets): reminder email before the deadline, `payment_intent.*` webhooks, a real email provider, SCA at bid time (already handled: a hold that needs SCA rejects the bid), retry schedule for soft declines, bid-form consent (HYR-69 follow-up).

## 3. Findings from the code

- `StripeAdapter.chargeSavedCard` calls `paymentIntents.create({ confirm, off_session, customer, payment_method, card only }, key close-charge:<bidId>)`. A `StripeCardError` becomes `declined` with `reason = decline_code ?? code` and the PI id from `error.payment_intent` (null if absent). A non-`succeeded` status cancels the PI and returns `declined`. `CardCharge` has no SCA outcome.
- Settle usecase (`collect` -> `chargeSavedCard` -> `fail` -> `RunnerUpFallback.fallBackFrom`). A failure with a PI id writes a `FAILED` escrow row in the same transaction as the outcome change. Unique `(stripe_payment_intent_id, type)`.
- Settle loop selects `CLOSED + PAYMENT_PENDING` only, claims a 5 minute lease. HYR-12 S6: `PAYMENT_PENDING` older than 1 h is a HYR-25 alert, so a waiting state must not reuse it.
- HYR-69 invariant: at most one `WON` bid per auction (partial unique index) = payer of record. A waiting winner stays `WON`.
- Tick today (HYR-69): `[materialize -> open] || [close -> settle]`, each phase `guarded`.
- HYR-68 notifier: post-commit, never rejects, at-most-once. Templates are pure (`settlementMessages`). The logging adapter logs bodies at `debug`.
- Bidder JWT (`BidderTokenService`): HS256, `iss hyrox-api`, `aud hyrox-bidder`, secret `BIDDER_JWT_SECRET`. No guest has a live token when the email link is clicked (24 h TTL, held in page memory), so the bidder token cannot authorise this page.
- No code knows the web base URL except `STRIPE_CONNECT_RETURN_URL` and CORS origins. Emails need a link base.
- Web: `GuestCardCapture.svelte` + `stripe-loader.ts` load Stripe.js and call `confirmCardSetup`; no route for guests besides `/dev/card`.

## 4. Decisions

### D1 (needs user answer): where does the auction wait?

| Option | What | For | Against |
|---|---|---|---|
| (a) New outcome `AuctionOutcome.PAYMENT_ACTION_REQUIRED` (RECOMMENDED) | Settle moves `PAYMENT_PENDING -> PAYMENT_ACTION_REQUIRED` with two new auction columns. A separate resolver handles it. | Settle loop and HYR-25 alerts keep their meaning. Distinct query for "waiting on a human". Winner stays `WON` (single-`WON` invariant intact). | One enum value, two columns, widening CAS predicates in three settle db writes (D6). |
| (b) Keep `PAYMENT_PENDING` plus a deadline column | Settle loop skips rows with a deadline. | One fewer enum value. | Overloads `PAYMENT_PENDING` ("retry me now"); every settle query and the HYR-25 alert grows a condition. |
| (c) New `BidStatus` | Mark bid `ACTION_REQUIRED`. | None. | Breaks "exactly one `WON`" and every downstream winner query. Rejected. |

### D2 (needs user answer): what does the bidder confirm?

| Option | What | Verdict |
|---|---|---|
| (a) Reuse the PaymentIntent from the failed off-session attempt (RECOMMENDED) | Gateway retrieves it; the page runs `confirmCardPayment(clientSecret, { payment_method })`. One PI per payment attempt: escrow shows `CAPTURED` or `FAILED` on the same PI, no orphan. | Stripe's documented recovery flow. Needs the PI to still be confirmable (see D3 spike). |
| (b) Create a fresh on-session PI when the link opens | Idempotency key per bid. | Two PIs for one sale; the failed one must be canceled; idempotency window is 24 h (equals our window). Fallback only if the spike shows the failed PI is not reusable. |

### D3: facts to verify before building (spike, plan Task 1)

In Stripe test mode with `pm_card_authenticationRequired` (and `4000002500003155`): after the failed off-session create, what are the PI `status`, `payment_method` and `last_payment_error`? Is `client_secret` readable by retrieve with the secret key? Does `confirmCardPayment(clientSecret, { payment_method })` complete? The adapter and the session response contract assume: status `requires_payment_method` or `requires_action`, secret readable, `payment_method` supplied by the client. If the spike disagrees, switch to D2(b); only slices A and E change.

### D4: detection

Adapter treats a card error with `code` or `decline_code` equal to `authentication_required`, and a returned status `requires_action`, as `{ outcome: 'authentication_required', paymentIntentId }`. If no PI id is available the outcome cannot be recovered: it stays `declined` (logged). The PI is NOT canceled in this case (today's `requires_action` branch cancels; that branch changes). New `CardCharge` member:

```ts
| { outcome: 'authentication_required'; paymentIntentId: StripePaymentIntentId }
```

### D5 (needs user answer): window length

Deadline = `min(now + 24 h, raceDate)`, `PAYMENT_ACTION_WINDOW_HOURS = 24` (code constant, like the proof window). If `raceDate <= now` the recovery is skipped and the failure goes straight to the HYR-69 fail path. Every payer in a fallback chain gets its own window (worst case 3 x 24 h, inside the 5-day close-to-race gap). Product call; shorter hurts the bidder, longer delays the athlete and the runner-up.

### D6: state, data and the CAS widening

Schema:

- `AuctionOutcome` += `PAYMENT_ACTION_REQUIRED`.
- `Auction.paymentActionDeadlineAt DateTime? @map("payment_action_deadline_at") @db.Timestamptz(3)`.
- `Auction.paymentActionIntentId String? @map("payment_action_intent_id")` (the PI to confirm; plain string column, branded at the db boundary like other Stripe ids).
- Cleared on every transition out of the state. No new table: the bid (`WON` bid = payer), the escrow rows and the bid status carry the history; chain steps overwrite the two columns.

Transition into the state, one transaction: CAS `outcome = PAYMENT_PENDING` -> `PAYMENT_ACTION_REQUIRED`, set deadline and PI id, `settlementClaimedAt = null`. No escrow row yet (a `FAILED` row would collide semantically with a later `CAPTURED` on the same PI).

Transition out (resolver, own db): 
- paid: `PAYMENT_ACTION_REQUIRED -> AWAITING_PROOF`, `CAPTURED` row (skipDuplicates), proof deadline, columns cleared.
- failed: `FAILED` row (PI, amount), then the existing `handOver` / `markPaymentFailed`.

To reuse the HYR-69 fallback, the CAS predicates of `markPaid`, `markPaymentFailed` and `handOver` in `SettleAuctionsUsecaseDb` widen from `outcome = PAYMENT_PENDING` to `outcome IN (PAYMENT_PENDING, PAYMENT_ACTION_REQUIRED)`. CLAUDE.md note: the resolver uses a narrow own db for its reads (`findAwaiting`, `loadAwaiting`) but writes through the settle db's methods, because the fallback's writes are entangled with HYR-69's hardened transaction. Interim shortcut, flagged for a cleanup pass.

`FallbackInput.settlement` narrows from `Settlement` to `Pick<Settlement, 'auctionId' | 'raceDate'>` (fallback reads only those).

### D7: authorising the link (needs user answer)

Signed JWT, new `PaymentRecoveryTokenService` in `src/bidders/` style, `aud = hyrox-payment-recovery`, `iss = hyrox-api`, claims `sub = auctionId`, `bid = bidId`, `exp = deadline`, HS256 with `BIDDER_JWT_SECRET` (distinct audience, no new secret; alternative: a new `PAYMENT_RECOVERY_JWT_SECRET`, one more deploy item). Stateless, but every use is checked against the database: auction is `PAYMENT_ACTION_REQUIRED`, the `WON` bid equals the `bid` claim (a stale link for an earlier payer never opens the runner-up's recovery), deadline not passed.

Rejected: reusing the bidder token (guest has none), an opaque token table (more schema, no gain, state check already revokes).

What a link holder can do: read amount, zone, race name, deadline, and confirm the stored PI. They cannot change the card or amount, and 3DS needs the cardholder. The email address is unverified guest input (HYR-68 Q6 stance).

### D8: API (public, guest bidder)

Two endpoints, new `PaymentRecoveryController` in `src/auctions/`:

`POST /payment-recoveries/session` (200, `Cache-Control: no-store`, throttle 10/min/IP)
- Body `{ "token": string }` (`@IsString @MaxLength(1024)`).
- 200 `{ amountCents, zone, raceName, deadlineAt, clientSecret, paymentMethodId }`. `paymentMethodId` is the PI's payment method, else the bidder's saved card (D3).
- 401 `recovery_token_invalid` (bad signature, audience, expiry, malformed). 410 `recovery_closed` (valid token, state moved on: paid, failed, other payer, deadline passed). 409 `payment_not_confirmable` (PI in a status that cannot be confirmed, for example `processing`). 502 `stripe_unavailable`.

No completion endpoint. After `confirmCardPayment` succeeds the page shows "Payment submitted, you will get a confirmation email". The resolver (D9) sees `succeeded` on the next tick (60 s). One code path decides paid-versus-expired, so the page cannot disagree with the tick. Rejected: a `/complete` endpoint (a second writer into the same transition, more tests, saves under a minute).

### D9: resolver

New usecase `ResolvePaymentActionsUsecase` (`src/auctions/usecases/resolve-payment-actions/`, own `*.usecase.db.ts`), run in the tick as a third concurrent branch (`[materialize -> open] || [close -> settle] || [resolve]`, `guarded`). Per auction in `PAYMENT_ACTION_REQUIRED`, paged by id:

```
snapshot = stripe.retrieveRecoveryIntent(pi)
succeeded                      -> db.markPaid (CAPTURED on pi) -> notify paid
processing                     -> leave (retry next tick), even past the deadline
deadline not passed            -> leave
deadline passed:
  stripe.cancelHold(pi)        (tolerant of already canceled)
  cancel throws and re-retrieve says succeeded -> paid
  fallback.fallBackFrom({ auctionId, raceDate, failedBid, failedCharge: { bidId, pi, amount } })
any throw                      -> deferred, logged, retried next tick
```

An intent already `canceled` (for example by an operator in the Stripe dashboard) is expired immediately, before the deadline: the bidder can no longer pay it, so waiting adds nothing (intended).

No lease: every write is a CAS (`markPaid`, `handOver`, `markPaymentFailed`), `cancel` is idempotent, notifications fire only when the CAS moved. Two instances can repeat Stripe reads, not effects. Cost: one `paymentIntents.retrieve` per waiting auction per tick (a handful at most).

Why the resolver also settles success rather than only expiry: a bidder who authenticates and closes the tab is still paid (money already taken by Stripe). No webhook subscription needed.

### D10 (needs user answer): soft-decline retry schedule (HYR-12 S3 c)

Recommend NO retry schedule in this ticket. Reasons:

1. No decline data exists. Public bidding is not live and HYR-69's fallback is dormant until the web consent follow-up. The ticket says "only if decline data justifies it".
2. HYR-69 already recovers the athlete's sale on a decline (next consenting bidder). A retry schedule delays that for a card that may never recover.
3. Decline codes are only in `warn` logs today; nothing is queryable.

Instead, a small separate ticket (slice G, recommended as its own ticket, not absorbed): persist the failure reason. `escrow_transactions.failure_code String?` filled on `FAILED` rows (decline code or `authentication_required`/`action_expired`), plus a runbook query. Revisit trigger (proposal): at least 30 `PAYMENT_FAILED` or handed-over payments and soft codes (`insufficient_funds`, `processing_error`, `try_again_later`) above 30 % of them.

### D11: notifications

- New kind `settlement_action_required_bidder`: subject "Confirm your payment: {zone} sponsorship at {race}", body with amount, deadline (race timezone) and the link. Never sent to the athlete (in-flight state, same as HYR-69 Q1). Idempotency key `<auctionId>:<bidId>:<kind>`.
- Link: `${PAYMENT_RECOVERY_BASE_URL}/pay/<token>`. New required env `PAYMENT_RECOVERY_BASE_URL` (web origin, no trailing slash), validated as URL in `env.validation.ts`. Alternative: derive from the first `CORS_ORIGINS` entry (fragile, rejected).
- Paid, failed (terminal), fallback-paid, fallback-failed messages reused as is. The failed copy ("we could not collect the payment ... no action needed") is acceptable after an expired window; a dedicated "you did not confirm in time" copy is a copy follow-up (Q4).
- Token is a credential: the logging adapter replaces the token segment of `/pay/<token>` with `***` unless `NODE_ENV !== 'production'`. Logs of the usecase never print it.

### D12: fallback interaction

Expiry calls the unchanged HYR-69 fail path: candidate lookup, cap `MAX_PAYER_ATTEMPTS = 3`, race guard, `handOver` (failed bid -> `PAYMENT_FAILED`, next candidate -> `WON`, auction back to `PAYMENT_PENDING`, `settlementAttempts` reset). Because the auction leaves `PAYMENT_ACTION_REQUIRED` on handover, the columns are cleared there (`handOver` and `markPaymentFailed` clear `paymentActionDeadlineAt` and `paymentActionIntentId`). A runner-up needing SCA goes through the same state again.

### D13: other

| # | Question | Decision |
|---|---|---|
| D13a | Usecase layer | Resolver is a usecase with its own db (reads only). The `PaymentRecoveryUsecase` (session endpoint) is a second usecase with its own db. Service methods are thin delegates. |
| D13b | Gateway | `retrieveRecoveryIntent(pi): Promise<RecoveryIntent>` where `RecoveryIntent = { id, status: 'succeeded' \| 'processing' \| 'confirmable' \| 'canceled', clientSecret: string, paymentMethodId: StripePaymentMethodId \| null }`; adapter brands ids; status mapping hides Stripe's enum from the usecase. `cancelHold` reused for cancel. |
| D13c | Tick result | `LifecycleTickResult` gains `actionRequired` (settle), `recovered`, `actionExpired`, `recoveryDeferred`. Log line unchanged shape. |
| D13d | HYR-25 | Alert on `PAYMENT_ACTION_REQUIRED AND payment_action_deadline_at < now - 1h` (resolver stuck). |
| D13e | Grill step | No user was reachable for `grill-me`; risky branches were stress-tested by the planner and appear in section 8. |

## 5. Flow

```
settle: charge saved card (fresh)
   charged                  -> paid                      (unchanged)
   declined/unusable        -> fail path (HYR-69)        (unchanged)
   authentication_required  -> raceDate <= now ? fail path
                               : markActionRequired(pi, deadline); email link
resolve (each tick):
   PI succeeded             -> AWAITING_PROOF, CAPTURED, paid emails
   deadline passed          -> cancel PI, FAILED row, HYR-69 fail path
web /pay/<token>:
   POST session -> confirmCardPayment(secret, {payment_method}) -> "submitted"
```

## 6. Testing

- Adapter: SCA by `code`, by `decline_code`, by returned `requires_action` (no cancel); SCA without PI id stays declined; `retrieveRecoveryIntent` status mapping and branding; secret never logged.
- Settle usecase: `authentication_required` -> `markActionRequired` + notify; `raceDate <= now` -> fail path; a throw defers; totals.
- Settle db (unit + int): `markActionRequired` CAS and columns; widened CAS in `markPaid`, `markPaymentFailed`, `handOver` accept both outcomes and clear the columns.
- Resolver usecase: each branch of D9 including `processing` past the deadline, cancel race ending `succeeded`, lost CAS (no notification), deferred on throw, paging.
- Resolver db (unit + int): selection, `loadAwaiting` joins WON bid and amount.
- Token service: round trip, wrong audience, expired, tampered; session usecase: each 401/410/409 branch, stale-bid link, success shape.
- Controller: 200 shape, `no-store`, DTO limits, 429.
- Templates: new kind, link present, athlete not notified, no decline code.
- Integration (fake gateway, throwaway Postgres): close -> settle SCA -> resolver success -> `AWAITING_PROOF`; SCA -> deadline -> fallback to runner-up; SCA -> deadline -> terminal; cancel race.
- Web: api client, component states (loading, ready, confirming, submitted, failed-retry, closed, invalid).
- Manual (test mode): spike cards from D3, then full flow with `stripe listen` not required.

## 7. Deploy

- New env `PAYMENT_RECOVERY_BASE_URL` (required; add to every environment before the settle slice ships). No new secret, dependency or webhook subscription.
- Migration before code (new enum value before settle writes it).
- Web page must be deployed before the first link can be sent: the backend slice that sends links merges after the web page is live, or `PAYMENT_RECOVERY_BASE_URL` points at a deployed page. Order: A, B, D, E, F, then C (switch-on).

## 8. Risks and stress-test notes

- Failed PI not reusable (D3): contained to the adapter and the session usecase.
- Bidder authenticates at the last second while the resolver cancels: cancel fails with an unexpected-state error, re-retrieve shows `succeeded`, treated as paid. Covered by a test.
- `processing` PI (some bank-redirect style flows; rare for cards): never expired while processing.
- Link forwarded or leaked: possessor can only start a 3DS challenge for the cardholder; the state check ends it at resolution.
- Email unverified or wrong: bidder never sees the link, window expires, fallback runs. Same outcome as today, only 24 h later.
- Athlete waits up to 24 h longer per SCA winner. Athlete is not told until resolution (Q3).
- Double charge: none by construction; one PI per payment attempt, deterministic key on the original charge, resolver only reads and cancels.
- Late 3DS completion after cancel: confirm fails on a canceled PI; the page shows `recovery_closed`/Stripe error.
- Tick cost: one retrieve per waiting auction per minute.
- HYR-12 spec S2 says an off-session `authentication_required` is a decline: this ticket supersedes that for the fresh-charge path.

## 9. Open questions (recommendation in brackets)

- Q0. Build this at all before decline data exists? SCA on a saved US card at close is rare, and HYR-69 already recovers the sale in the common case. The ticket scopes it in [build, but it is the lowest-value slice stack: roughly 2_650 lines for a rare path; if cost matters, stop after slice A and let HYR-69 handle it].
- Q1 / D1 outcome `PAYMENT_ACTION_REQUIRED` [yes].
- Q2 / D2 reuse the failed PI [yes, pending spike].
- Q3. Tell the athlete when a payer enters or leaves the waiting state [no, only the final result].
- Q4. Dedicated "not confirmed in time" failure copy [defer to copy follow-up].
- Q5 / D5 window 24 h capped at race date [yes].
- Q6 / D7 JWT with `BIDDER_JWT_SECRET`, distinct audience [yes].
- Q7 / D8 no completion endpoint, resolver decides [yes].
- Q8 / D10 no soft-decline retry now; capture failure codes in a separate ticket [yes].
- Q9 reminder email before the deadline [no, follow-up].
- Q10 / D11 debug logging of the link in non-production [yes].

## 10. Size and split

About 2_650 changed lines with tests (docs excluded), backend plus web, one public actor (guest bidder) plus a system job. Over the 800 cap and over one layer, so stacked slices (details in the plan):

| Slice | Layer | Content | Est. lines | Depends on |
|---|---|---|---|---|
| docs | docs | spec + plan | docs only | rebase onto `hyr-69` |
| A | backend, stripe | SCA outcome, `retrieveRecoveryIntent`, adapter specs, D3 spike notes | ~300 | none |
| B | schema + backend | enum, 2 columns, migration, `markActionRequired`, widened CAS, clear columns | ~400 | none (parallel with A) |
| C | backend, settlement | settle usecase transition, link email + template, env, logging redaction (the switch-on) | ~400 | A, B, E |
| D | backend, job | resolver usecase + db + module, tick wiring, counters, int specs | ~600 | A, B |
| E | backend, public API | token service, session usecase + db + controller + DTO + specs | ~600 | A, B |
| F | web | `/pay/[token]` page, component, api client, specs | ~350 | E contract (parallel against a fake api) |
| G (own ticket, optional) | schema + backend | `failure_code` on `FAILED` escrow rows | ~100 | none |

Build order: A and B in parallel; then D and E in parallel; F after E (can start against a fake api); C last. The switch-on happens in C; A, B, D, E, F are dormant until then (no auction ever enters the state). The token service ships in E and C consumes it.

## 11. Follow-ups (own tickets)

1. Slice G: persist decline and failure codes, runbook query, retry-schedule revisit (D10).
2. Reminder email before the deadline.
3. `payment_intent.succeeded` webhook as a faster path than the 60 s tick.
4. Copy review for the new and reused messages; "not confirmed in time" variant.
5. Cleanup: resolver writes go through the settle db (D6 interim shortcut).
6. HYR-25 alerts (D13d).

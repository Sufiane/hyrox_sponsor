# HYR-125: `/pay/<token>` payment recovery page (HYR-70 web slice F)

Status: draft for review. Date: 2026-12-29. Linear: HYR-125 (branch `djibouti/hyr-125-pay-page`, based on `origin/main` at `22132b1`).
Builds on: HYR-70 (`2026-12-05-hyr-70-sca-recovery-design.md`, D2, D8, D9, D11 stay valid), HYR-75 (`2026-12-12-hyr-75-wire-sca-recovery-design.md`, `PAYMENT_RECOVERY_BASE_URL` is optional there).
Layer and actor: web only, public guest bidder. No backend change.
Process note: no user was reachable for `grill-me`; risky branches are stress-tested in section 9 and open questions are in section 10.

## 1. Problem

A winning bidder whose close charge needs 3-D Secure gets an email with `${PAYMENT_RECOVERY_BASE_URL}/pay/<token>` (backend built and merged: `POST /payment-recoveries/session`, resolver tick, notifier). `web/src/routes` has no `pay` route, so the link 404s and recovery cannot be switched on (stripe-launch-checklist A4/C7).

## 2. Verified backend contract (re-read in code)

`src/auctions/payment-recovery.controller.ts`, `open-payment-recovery.usecase.ts`, `payment-recovery-token.service.ts`:

| Status | Body `message` | Cause | Page state |
|---|---|---|---|
| 200 | `{ amountCents, zone, raceName, deadlineAt (ISO), clientSecret, paymentMethodId }` | open session | ready |
| 401 | `recovery_token_invalid` | bad signature, audience, issuer, expired JWT, malformed, missing claims | invalid |
| 410 | `recovery_closed` | no auction, outcome not `PAYMENT_ACTION_REQUIRED`, token bid is not the won bid, deadline passed, no recovery intent, intent `succeeded`/`canceled` | closed |
| 409 | `payment_not_confirmable` | intent `processing`, or no payment method to confirm with | busy |
| 429 | (throttler) | 10 per minute per IP | throttled |
| 502 | `stripe_unavailable` | Stripe retrieve failed | retry |
| 400 | `validation_failed` | empty or over 1024 chars token | invalid |
| network | n/a | fetch rejects | retry |

Headers: `Cache-Control: no-store`. The token is a JWT whose `exp` equals the payment deadline, so after the deadline the same link answers 401 (JWT expiry) or 410 (usecase check), depending on which check fires first. The backend cannot tell "already paid" from "expired" from "no longer needed" (all 410). `deadlineAt` is the only time value; there is no server clock and no race timezone in the response. `Date` is not CORS-exposed, so a clock offset cannot be derived.

`errorCode(response)` (`web/src/lib/auth/error-code.ts`) reads Nest's `message` string, which is what `sendJson` already returns as `code`.

## 3. Decisions

### D1: no backend change (and no token-scoped status endpoint)

Question: do we need `GET`/`POST` status to tell "paid" from "expired"? No. A bidder who just paid reads "payment submitted, a confirmation email follows" on the page itself; a bidder who re-opens the link later gets one honest 410 copy that covers all three cases ("paid, expired or cancelled; check your email, nothing to do if you already paid"). A status endpoint would be a second public credentialed surface and a second reader of the state the resolver owns (HYR-70 D9). Revisit only if support sees confusion (open question Q3).

### D2: session POST runs in the browser only (`ssr = false` for `/pay/[token]`)

The response contains `clientSecret`. Rendering it server-side would put it in SSR HTML, and an SSR fetch would also hit the throttle with the BFF's IP unless the client IP is forwarded. Browser-only means: secret exists only in memory of the tab that holds the link; the document served for `/pay/<token>` is a static shell identical for every token (cacheable in principle, though we send `no-store`); the throttle sees the real client IP, as it does for bids (`createBidApi` calls the API directly from the browser; `CORS_ORIGINS` already lists the web origin). Cost: a flash of the loading state, no content for non-JS clients (a payment needs JS anyway). Implementation: `+page.ts` with `export const ssr = false` and a universal `load` that returns `{ token: params.token }`. A universal load (not `+page.server.ts`) also means no `__data.json` request carries the token to the web server a second time.

The token is still in the request path, so the web server and any proxy see and may log it. That follows from HYR-70 D11 (path segment, fixed). Mitigation: the token is single-purpose and dies at the deadline (at most 24 h). Ops note in README: do not enable access-log path capture for `/pay/*` in the web host; if unavoidable, accept the 24 h exposure.

### D3: keep the token in the address bar (do not `replaceState` it away)

Decision: do not strip it. Arguments for stripping: shoulder-surf and browser-history exposure, and Stripe.js reports the page URL to Stripe. Arguments against, which win: (1) reload, back-forward cache restore, and "open the email again" are the natural retry paths after a failed 3DS on mobile, and a stripped URL turns every reload into a dead page; (2) the only sink that matters, the Referer header, is closed by `Referrer-Policy: no-referrer` (header, `<meta>`, and `referrerpolicy` on the page's own `fetch`); (3) the token only authorises opening a payment session for the cardholder's own saved card, and it expires at the deadline; (4) keeping it in `sessionStorage` to survive reload would just move the credential into script-readable storage. Stripe already receives the full PaymentIntent client secret, so the URL adds nothing material for Stripe. Re-open if the product owner wants shorter exposure (Q4).

### D4: Stripe confirmation in a new file, not in `stripe-loader.ts`

`web/src/lib/pay/stripe-confirm.ts` exports `createPaymentConfirmLoader(publishableKey)` returning an injected `PaymentConfirmLoader = () => Promise<PaymentConfirmer | null>`, same shape and semantics as `createStripeLoader` (null when unconfigured, throws `stripe_load_failed`, retry after a failed load, cached promise). `PaymentConfirmer.confirm(clientSecret, paymentMethodId)` wraps `stripe.confirmCardPayment(clientSecret, { payment_method })`; `confirmCardPayment` handles the 3DS challenge (modal iframe) itself, so no separate `handleNextAction` call. It returns `{ ok: true, status: 'succeeded' | 'processing' }` or `{ ok: false, kind, message }`.

Why not extend `stripe-loader.ts` as first suggested: adding a method to the exported `StripeClient` interface forces every existing stub typed `StripeClient` (GuestCardCapture specs, HYR-124's new bidder portal tests) to add it or fail `svelte-check`, and HYR-124 is editing `lib/bidder` in a sibling worktree. A separate file has zero overlap and the same test seam. Cost: a second `loadStripe` call site (about 15 duplicated lines of caching). The page never loads both. If the coordinator prefers extending `stripe-loader.ts`, the change is additive (one interface member, one wrap method) but carries the merge risk; it is not recommended.

Result mapping (Stripe `error.type` / `error.code`; only these strings, no Stripe object leaves the file):

| Stripe result | `kind` | Copy |
|---|---|---|
| `paymentIntent.status` `succeeded` or `requires_capture` | ok `succeeded` | submitted |
| `paymentIntent.status` `processing` | ok `processing` | submitted ("processing") |
| `card_error` with `payment_intent_authentication_failure` | `authentication_failed` | "Your bank could not verify this payment." |
| other `card_error` | `declined` | "Your bank declined this payment." |
| `code === 'payment_intent_unexpected_state'` | `closed` | "This payment is no longer open." (treated like 410: someone or the resolver moved it on) |
| anything else (network, rate limit, api error) | `unavailable` | "We could not reach our payment provider." |

Copy never echoes Stripe's raw message (may contain card details or decline codes the bidder should not parse); decline codes stay out of the UI, consistent with HYR-70 D11.

### D5: retry same card only; no "enter a new card"

The session pins `paymentMethodId` (the intent's method, else the bidder's saved card) and the client secret is bound to that intent. There is no endpoint to swap the method, so the page cannot offer a new card without a backend change. Failure copy therefore offers: "Try again" (same card, reusing the held secret; a decline resets the intent to `requires_payment_method` and Stripe accepts the same method again), and static guidance: contact your bank to approve the payment, or wait: if the window closes the sale moves to the next bidder and no further charge happens. No contact address exists in the web app today (no `mailto` in `web/src`), so the copy does not invent one (Q2).

After a failed attempt the page does not re-POST the session. Re-opening the link does (fresh GET of state); that is the recovery path if the resolver already moved on.

### D6: states

`loading` -> `ready` | `invalid` | `closed` | `busy` | `throttled` | `retry` | `unconfigured`
`ready` -> `confirming` -> `submitted` | `failed` (`declined`, `authentication_failed`, `unavailable`) | `closed`
`ready` -> `expired` (client countdown reaches 0)

| State | Heading | Body | Actions |
|---|---|---|---|
| loading | "Opening your payment" | skeleton | none; `role=status` |
| ready | "Confirm your payment" | race name, zone (label via `BODY_ZONE_LABELS`, raw value fallback), amount (`formatCents`), deadline (local time with zone abbreviation) + `Countdown` ("Time left to confirm") | "Confirm payment {amount}" (min 44 px) |
| confirming | same | button disabled, "Confirming with your bank..." | none; `aria-busy` |
| submitted | "Payment submitted" | "We are confirming it with your bank. A confirmation email follows within a few minutes. You can close this page." | none |
| failed | "Payment not completed" | kind-specific line + "You can try again until {deadline}." | "Try again" |
| closed (410) | "This payment link is closed" | "It may already be paid, have expired, or no longer be needed. If you already paid, a confirmation email is on its way. Nothing else to do." | link to auctions |
| expired (client) | "Time to confirm has passed" | "The window closed at {deadline}. The sale moves to the next bidder. You will not be charged." | "Check again" (re-POST, covers client clock ahead) |
| invalid (401/400) | "This link does not work" | "Open the link from your latest email again. If it still fails, the link may have expired." | none |
| busy (409) | "Payment in progress" | "Your bank is still processing a payment for this sale. Check back in a few minutes; you will get an email either way." | "Check again" |
| throttled (429) | "Too many attempts" | "Wait a minute, then try again." | "Try again" |
| retry (502, network) | "We could not load this page" | "Check your connection and try again." | "Try again" |
| unconfigured | "Card payments are not available" | "Payment confirmation is not set up here. Try again later." | none |
| Stripe.js load failure | as retry | | "Try again" re-runs the loader |

Expiry on the client: the shown deadline is authoritative only for display; backend is authoritative. When the `Countdown` reaches 0 and the state is `ready` or `failed`, switch to `expired`; "Check again" re-POSTs, which returns 410 (stay expired, closed copy) or 200 (client clock was ahead, back to `ready`). Never interrupt `confirming`. Clock offset is 0 because the API gives no server time (section 2); a skewed device clock is handled by the re-POST, not by guessing.

### D7: timezone-aware deadline

`formatDeadline(iso, { locale, timeZone })` uses `Intl.DateTimeFormat` with `dateStyle: 'medium'`, `timeStyle: 'short'`, `timeZoneName: 'short'`, defaulting to the browser's zone, e.g. "Dec 30, 2026, 9:14 PM CET". The email states the deadline in the race timezone, the API gives no race timezone, so the page shows the viewer's zone with its abbreviation and the countdown carries the absolute truth. Adding `raceTimezone` to the response is a possible tiny backend ticket (Q5); not needed for correctness.

### D8: hardening for a URL that is a credential

- `hooks.server.ts` `handle`: for pathnames `/pay` or `/pay/...` set `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. Pure helper in `web/src/lib/routing/recovery-headers.ts` (testable) applied after `resolve`. This covers the static SSR-off shell and the error page. `ssr = false` means the head `<meta>` tags are client-rendered, so the header is the load-bearing control and the `<svelte:head>` `robots` and `referrer` metas are belt and braces.
- Page `fetch` for the session uses `referrerPolicy: 'no-referrer'`, `credentials: 'omit'`, `cache: 'no-store'`, token in the POST body only (never a query string).
- Token never logged (`console.*`), never placed in `data-*`, `aria-*`, error messages, analytics (none exist), or thrown `Error` text. Component specs assert no `console` call receives the token.
- `resolveNavMode` returns `'minimal'` for `/pay` paths: no marketing nav on a payment page, and the layout's athlete `session.bootstrap()` refresh call still fires but is harmless; hiding the nav removes outbound clickable links that could carry a referrer if the header were ever dropped (footer links remain; the header policy covers them).
- `robots.txt`: none exists in `web/static`; not added (header is sufficient and a Disallow line would advertise the path).

### D9: bid-time SCA decline cannot link to `/pay` (answer to the routing question)

Backend facts: at bid time `PlaceBidUsecase.authorize` maps every hold refusal to `PaymentRequiredError('card_declined')` (HTTP 402) and `ForbiddenError('card_required')` for unusable methods. The detailed reason (`authentication_required`, intent status `requires_action`, decline code) exists only in `HoldAuthorization.reason` and a server log line (`stripe.adapter.ts` `holdRefusal`, `toHoldAuthorization`). The API emits no distinguishable SCA code at bid time, and `web/src/lib/auctions/bid-errors.ts` maps `card_declined` to "Your card was declined. The bid was not placed."

A recovery token exists only after auction close, issued by the settlement notifier for a won auction in `PAYMENT_ACTION_REQUIRED`. At bid time there is no auction outcome, no deadline and no PaymentIntent for the bidder to confirm (a rejected hold is canceled). Therefore a bid-time decline cannot link to `/pay`, and this ticket makes no change to `BidForm`, `bid-errors.ts` or the backend. I am not inventing a code. Whether bid-time SCA needs its own product answer (on-session hold confirmation, or at least distinct copy such as "your bank wants to verify this card, try another card") is open question Q1 and would be a new feature/ticket across backend and web, not an extension of this one.

### D10: deploy config acceptance criterion

`PAYMENT_RECOVERY_BASE_URL` already exists in `.env.example` (commented), README line 367 (optional, unset = recovery off), `docs/runbooks/pre-deploy-checklist.md` row (section 2) and `stripe-launch-checklist` A4/C7. There is no Railway or other deploy manifest in the repo (only `.github/workflows/ci.yml`), so there is nothing to invent. This ticket updates the existing pattern: README gets a "Payment recovery page (HYR-125)" section (web env: `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_API_BASE_URL`, `CORS_ORIGINS` must include the web origin, set `PAYMENT_RECOVERY_BASE_URL` to the web origin without trailing slash, access-log note from D2); the pre-deploy row changes from "Unset unless the `/pay` page is deployed" to "Set to the web origin once `/pay` is deployed and A4 chose recovery on; unset = recovery off"; stripe-launch-checklist A4/C7 swap "HYR-70 slice F" for "`/pay` page (HYR-125, merged)". Deploy order from HYR-70 section 7 holds: web page live first, then set the env var (optional env makes this a config flip, no code deploy).

## 4. Components and files

All under `web/src` (paths relative).

| File | Purpose |
|---|---|
| `lib/pay/payment-recovery-api.ts` | `createPaymentRecoveryApi(baseUrl, fetch)`: `openSession(token) -> ApiResult<RecoverySession>`; validates 200 body shape (like `isPlaceBidResponse`); reuses `sendJson` |
| `lib/pay/payment-recovery-errors.ts` | `recoveryErrorKind(status, code) -> 'invalid' \| 'closed' \| 'busy' \| 'throttled' \| 'retry'` and the copy table |
| `lib/pay/stripe-confirm.ts` | D4 |
| `lib/pay/format-deadline.ts` | D7 |
| `lib/pay/PaymentRecoveryPanel.svelte` | state machine and markup; props `{ token, api, confirmLoader, now?, timeZone? }` (all injected, so specs stub Stripe and time) |
| `routes/pay/[token]/+page.ts` | `ssr = false`, `load` returns `{ token }` |
| `routes/pay/[token]/+page.svelte` | builds the browser api and loader (`VITE_API_BASE_URL`, `VITE_STRIPE_PUBLISHABLE_KEY`), `<svelte:head>` title and metas, renders the panel |
| `lib/routing/recovery-headers.ts` | `isRecoveryPath`, `recoveryHeaders` |
| `hooks.server.ts` | apply headers (3 lines) |
| `lib/shell/nav-model.ts` | `/pay` -> `'minimal'` |
| Reused unchanged | `Countdown.svelte`, `auction-clock.ts` (`remainingMs`), `format-cents.ts`, `BODY_ZONE_LABELS`, `ui-classes.ts` tokens (`CARD_BOLD_CLASS`, `PRIMARY_BUTTON_CLASS`, `BANNER_*`, `HERO_CLASS`, `EYEBROW_CLASS`), `ApiResult`/`sendJson` |

Accessibility: one `<h1>` per state, heading receives focus (`tabindex="-1"`) on every state change after the first load (reuse the `tick()` focus pattern from `GuestCardCapture`); status copy in a single `role="status"` live region (`role="alert"` for failure states); countdown keeps its existing sr-only timer; button min height 44 px (`min-h-11`), disabled while confirming with `aria-busy`; amount, zone, race in a `<dl>`; colour tokens only (no hard-coded colours); layout single column, `max-w-md`, mobile first.

Conventions apply (explicit return types, no single-letter names, braces and blank lines, no barrels, `snake_case` codes, nested `describe('when ...')` specs). `import.meta.env` reads stay in the route file so the panel stays pure.

## 5. Testing

Vitest + testing-library, all with injected fakes (no network, no real Stripe, fake timers for the clock):

- `payment-recovery-api`: 200 maps; invalid 200 body -> `request_failed`; 401/410/409/429/502 pass `status`/`code`; network reject; request is `POST`, JSON body is exactly `{ token }`, `referrerPolicy: 'no-referrer'`, `credentials: 'omit'`, token not in the URL.
- `payment-recovery-errors`: every table row, unknown code with unknown status -> `retry`.
- `stripe-confirm`: unconfigured -> null; load failure rejects then retries; confirm maps each row of the D4 table; passes `payment_method`; caches the load.
- `format-deadline`: fixed zone, zone abbreviation present, DST edge.
- Panel: each state in D6 (nested `describe('when ...')`): loading -> ready, confirm happy path to submitted, `processing` result copy, decline then retry succeeds, authentication failed copy, unexpected-state -> closed, expiry at 0 -> expired, "Check again" 410 vs 200, 410/401/409/429/502/network, unconfigured, loader rejects then retry, button disabled while confirming (single confirm call on double click), focus moves to the new heading, token never passed to `console`, no token in the DOM.
- Route spec (`routes/pay/[token]/pay-page.spec.ts`): renders with `data.token`, issues one session POST, `load` returns the param and `ssr` is false.
- Hooks spec: `/pay/abc`, `/pay`, `/pay/abc/x` get all three headers; `/auctions` and `/payments` do not; existing dev-route cases unchanged.
- Nav spec: `/pay/x` -> `minimal`.

Screenshots (not committed tooling, no new dependency): see plan task 8. Playwright 1.66.1 is already installed at `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/pw/node_modules` with Chromium cached in `~/Library/Caches/ms-playwright`; this worktree has no `node_modules` yet, so `npm install` at the repo root is required first, and Playwright is run from the sibling `pw` directory, never added to a `package.json`. Stripe is stubbed by Playwright route interception of `https://js.stripe.com/**` (the real `loadStripe` injects that script, then calls `window.Stripe`), so no dev-only flag or test code ships in the app.

## 6. Size and split

Estimate (lines, tests and docs included): lib units ~330 (api 45+70, errors 45+40, confirm 55+70, deadline 15+20 minus overlap), hardening ~100 (headers 20+30, hooks 5+15, nav 8+12, README/runbooks 30 counted below), panel ~420 (200 + 220), route ~85, docs ~40. Total about 950, over the 800 cap. Proposed split, same actor, same layer (web), sequential:

- PR A "foundations", ~450: `payment-recovery-api`, `payment-recovery-errors`, `stripe-confirm`, `format-deadline`, `recovery-headers` + hooks + nav change, all with specs. No UI; mergeable, `/pay` still 404s.
- PR B "page", ~500, after A: `PaymentRecoveryPanel` + spec, route + route spec, README and runbook updates, committed screenshots (`docs/qa/pay/`, binary, not counted).

If the coordinator would rather ship one PR, the honest size is ~950; the split costs one extra review round and no rework.

## 7. Merge-conflict and coordination risks

- HYR-124 (sibling `yokohama`, bidder portal): this plan touches no file under `routes/bidder` or `lib/bidder`. `stripe-loader.ts` is untouched (D4). `hooks.server.ts` and `nav-model.ts` are small shared files; both edits are additive (one helper call, one early return).
- `README.md` is a hot file; keep the new section appended near the Payment recovery section to limit conflicts.

## 8. Not in scope

Backend changes; new-card entry; reminder emails; race timezone in the response (Q5); changing `BidForm`/`bid-errors` (Q1); a completion or status endpoint (D1); analytics; `robots.txt`; HYR-124.

## 9. Risks and stress-test notes

- Stripe.js `confirmCardPayment` on a PI whose `payment_method` is already attached and `requires_action`: works with `{ payment_method }` or without; passing it is harmless and matches HYR-70 D2. If the HYR-70 D3 spike showed the failed PI is not reusable, D2(b) of HYR-70 changes the response contract (backend slice E); this spec assumes the contract as merged.
- Double submit: guard with a state check plus disabled button; spec asserts one `confirm` call.
- Bidder closes the 3DS modal: Stripe returns an authentication-failure error; the page shows the failed state with "Try again", which re-launches the challenge.
- Resolver cancels the PI while the page is open: `confirmCardPayment` fails with `payment_intent_unexpected_state` -> `closed` copy (the sale is gone), not a retry loop.
- Success but resolver slow: copy promises "within a few minutes", not instant.
- Throttle: 10/min/IP; a shared mobile-carrier NAT could trip it; the 429 state has a retry button, no auto-retry loop.
- Token in the web server path log (D2) is a known, bounded exposure.
- A skewed client clock: handled by the re-POST on expiry (D6) and never by blocking an in-flight confirm.
- SvelteKit `ssr = false` with `adapter-node`: the shell is still served by the server, so the headers hook runs (spec covers it).

## 10. Open questions

- Q1 (product): bid-time SCA. The API only says `card_declined`; there is no link target. Options: leave as is; ask backend for a distinct code and show "your bank wants to verify this card, add another card" (new ticket, backend + web); or build on-session bid holds (large feature). Recommendation: leave as is until decline data exists (same reasoning as HYR-70 Q0).
- Q2 (product): a support contact for the declined and 410 copy. None exists in `web/src`. Recommendation: add one in a copy follow-up ticket; this page uses no contact line.
- Q3 (product): is one merged 410 copy acceptable, or do we want a token-scoped status endpoint to distinguish "already paid"? Recommendation: merged copy; revisit with support data.
- Q4 (product/security): keep the token in the address bar (D3) or strip it at the cost of dead reloads. Recommendation: keep.
- Q5 (backend nicety): add `raceTimezone` to the session response so the page can match the email's deadline wording. Recommendation: follow-up ticket, not blocking.
- Q6 (coordinator): accept the two-PR split, and accept `stripe-confirm.ts` as a separate file instead of extending `stripe-loader.ts` (D4).

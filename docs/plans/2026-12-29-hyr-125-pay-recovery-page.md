# HYR-125 `/pay/<token>` payment recovery page: implementation plan

Spec: `docs/specs/2026-12-29-hyr-125-pay-recovery-page-design.md` (decisions D1-D10, open questions Q1-Q6).
Goal: web page that opens a payment recovery session from an emailed token and confirms the card payment with Stripe.js. Frontend only, no backend change.
Stack: SvelteKit 3, Svelte 5, Tailwind 4, vitest + testing-library (run from `web/`: `npx vitest run <file>`).
Conventions (CLAUDE.md): explicit return types, no single-letter names, braced `if` with blank line before `if/for/return/throw`, no barrels, snake_case codes, minimal comments, `_` in 5+ digit literals, nested `describe('when ...')`, exact dep pins (no new deps in this plan). Conventional commits; stage and stop, do not commit (user reviews with `/crit`).

## Ticket split (needs approval, see spec section 6)

Total estimate about 950 lines including tests and docs, over the 800 cap. Same actor (public bidder) and same layer (web), sequential.

| PR | Scope | Est. lines | Depends on |
|---|---|---|---|
| A foundations | tasks 1-6: api client, error mapping, stripe-confirm, deadline format, headers + hooks, nav | ~450 | none |
| B page | tasks 7-9: panel, route, docs, screenshots (images not counted) | ~500 | A |

Tasks 1-4 are independent of each other and of 5-6 (parallelisable inside A). Backend: none. Frontend: all.

Setup once (not a task for the diff): `npm install` at repo root of this worktree (no `node_modules` yet), then `cd web && npx svelte-kit sync`.

Merge-conflict guard: do not edit `web/src/routes/bidder/**`, `web/src/lib/bidder/**` (HYR-124 owns them). `hooks.server.ts` and `nav-model.ts` edits are additive and tiny.

---

## PR A

### Task 1: session API client (~115 lines)

Files: create `web/src/lib/pay/payment-recovery-api.ts`, `payment-recovery-api.spec.ts`.

Interface:
```ts
export interface RecoverySession {
  amountCents: number; zone: string; raceName: string;
  deadlineAt: string; clientSecret: string; paymentMethodId: string;
}
export interface PaymentRecoveryApi { openSession(token: string): Promise<ApiResult<RecoverySession>>; }
export function createPaymentRecoveryApi(baseUrl: string, fetchImpl: typeof fetch): PaymentRecoveryApi;
```
Model on `web/src/lib/auctions/bid-api.ts` (`sendJson`, `isXResponse` guard returning `{ ok:false, status:502, code:'request_failed' }` on a malformed 200).

- [ ] Write failing spec. Cases (nested describes): `when the backend answers 200` (returns value; request is `POST ${baseUrl}/payment-recoveries/session`, header `content-type: application/json`, body exactly `{"token":...}`, `referrerPolicy: 'no-referrer'`, `credentials: 'omit'`, `cache: 'no-store'`, token absent from URL); `when the 200 body is malformed` (502 `request_failed`); `when the backend answers 401/410/409/429/502` (status and code pass through; 429 with non-JSON body gives `request_failed` code); `when the network rejects` (502 `request_failed`).
- [ ] Run, expect fail. Implement. Run, expect pass.
- [ ] Stage.

### Task 2: error mapping (~85 lines)

Files: create `web/src/lib/pay/payment-recovery-errors.ts`, `.spec.ts`.

```ts
export type RecoveryProblem = 'invalid' | 'closed' | 'busy' | 'throttled' | 'retry';
export function recoveryProblem(status: number, code: string): RecoveryProblem;
```
Map: 401 or 400 -> invalid; 410 -> closed; 409 -> busy; 429 -> throttled; everything else (502, `request_failed`, 5xx, unknown) -> retry. Copy lives in the panel (Task 7), not here, so this file stays pure.

- [ ] Spec table via `it.each` per row plus unknown -> retry. Fail, implement, pass. Stage.

### Task 3: Stripe confirm seam (~125 lines)

Files: create `web/src/lib/pay/stripe-confirm.ts`, `stripe-confirm.spec.ts`. Do NOT touch `lib/bidder/stripe-loader.ts` (spec D4).

```ts
export type PaymentConfirmResult =
  | { ok: true; status: 'succeeded' | 'processing' }
  | { ok: false; kind: 'declined' | 'authentication_failed' | 'closed' | 'unavailable' };
export interface PaymentConfirmer { confirm(clientSecret: string, paymentMethodId: string): Promise<PaymentConfirmResult>; }
export type PaymentConfirmLoader = () => Promise<PaymentConfirmer | null>;
export function createPaymentConfirmLoader(publishableKey: string | undefined): PaymentConfirmLoader;
```
Same loader semantics as `createStripeLoader` (null when key missing or empty, throws `stripe_load_failed`, clears the cached promise on failure). `confirm` calls `stripe.confirmCardPayment(clientSecret, { payment_method })`; no raw Stripe message is returned.

Mapping: `paymentIntent.status` in `succeeded`/`requires_capture` -> ok `succeeded`; `processing` -> ok `processing`; `error.code === 'payment_intent_authentication_failure'` -> `authentication_failed`; `error.code === 'payment_intent_unexpected_state'` -> `closed`; other `error.type === 'card_error'` -> `declined`; anything else, including a thrown rejection and an unexpected status -> `unavailable`.

- [ ] Spec mocks `@stripe/stripe-js` exactly like `lib/bidder/stripe-loader.spec.ts` (`vi.mock`). Cases: no key -> null and `loadStripe` not called; load returns null -> rejects `stripe_load_failed`; retry after failed load; loads once; every mapping row above; `payment_method` forwarded; rejection -> `unavailable`.
- [ ] Fail, implement, pass. Stage.

### Task 4: deadline formatting (~35 lines)

Files: create `web/src/lib/pay/format-deadline.ts`, `.spec.ts`.

```ts
export function formatDeadline(iso: string, options?: { locale?: string; timeZone?: string }): string;
```
`Intl.DateTimeFormat(locale ?? 'en-US', { dateStyle: 'medium', timeStyle: 'short', timeZoneName: 'short', timeZone })`.

- [ ] Spec: fixed `timeZone: 'Europe/Paris'` and `'America/New_York'` produce the zone abbreviation; a DST-boundary instant; invalid ISO returns the input unchanged (never throws). Fail, implement, pass. Stage.

### Task 5: security headers + hook (~70 lines)

Files: create `web/src/lib/routing/recovery-headers.ts`, `recovery-headers.spec.ts`; modify `web/src/hooks.server.ts`, `web/src/hooks.server.spec.ts`.

```ts
export function isRecoveryPath(pathname: string): boolean;               // '/pay' or startsWith '/pay/', case-insensitive
export const RECOVERY_HEADERS: Readonly<Record<string, string>>;         // X-Robots-Tag: noindex, nofollow, noarchive; Referrer-Policy: no-referrer; Cache-Control: no-store
```
In `handle`, after the existing dev-route check: if `isRecoveryPath(event.url.pathname)`, set each header on `response` (`response.headers.set`), then return it.

- [ ] Specs: helper (`/pay`, `/pay/abc`, `/PAY/abc`, `/pay/abc/x` true; `/payments`, `/auctions/pay`, `/` false). Hooks spec (existing mocking pattern in file): a `/pay/abc` 200 response carries all three headers; a `/pay/abc` 404 response also does; `/auctions` has none; existing dev-route cases still pass.
- [ ] Fail, implement, pass. Stage.

### Task 6: minimal nav on `/pay` (~25 lines)

Files: modify `web/src/lib/shell/nav-model.ts` and its spec (`nav-model.spec.ts`, find with `ls web/src/lib/shell`).

In `resolveNavMode`, before the athlete check: `/pay` or `/pay/...` returns `'minimal'` regardless of session status (same `matchesPrefix` helper already in the file).

- [ ] Spec: `describe('when the path is /pay/<token>')` -> minimal for authenticated, anonymous and pending sessions; `/payouts`-style neighbours unaffected (`/account/payouts` still athlete). Fail, implement, pass.
- [ ] Run `cd web && npx vitest run src/lib/pay src/lib/routing src/hooks.server.spec.ts src/lib/shell`. All green. Stage. PR A ready; tell user to run `/crit`.

---

## PR B (starts after A is merged or branched on top)

### Task 7: panel component (~420 lines)

Files: create `web/src/lib/pay/PaymentRecoveryPanel.svelte`, `PaymentRecoveryPanel.spec.ts`.

Props: `{ token: string; api: PaymentRecoveryApi; confirmLoader: PaymentConfirmLoader; now?: () => number; timeZone?: string }`.

State machine (spec D6): `loading | ready | confirming | submitted | failed | closed | expired | invalid | busy | throttled | retry | unconfigured`, plus `failedKind` and held `session`/`confirmer` (plain `let`, not `$state`, for the secret and confirmer; the secret never goes into the DOM).

Behaviour:
1. On mount: `api.openSession(token)` and `confirmLoader()` in parallel. Loader null -> `unconfigured`; loader throws -> `retry`; `openSession` failure -> `recoveryProblem(status, code)`; both fine -> `ready`. Opening is guarded so a re-render never POSTs twice.
2. `ready`/`failed`: `<Countdown targetIso={deadlineAt} offsetMs={0} label="Time left to confirm" {now} />`. A `$derived` remaining value from `remainingMs(deadlineAt, nowMs, 0)` (own 1 s tick, same pattern as the auction page) flips `ready`/`failed` to `expired` at <= 0; never while `confirming`.
3. Confirm button: disabled unless `ready`/`failed`; sets `confirming`, calls `confirmer.confirm(secret, paymentMethodId)`; ok -> `submitted`; `closed` -> `closed`; other failures -> `failed` with kind copy (decline, authentication failed, unavailable). Retry reuses the held secret.
4. "Check again" (expired and busy states) and "Try again" (throttled/retry) re-run step 1's `openSession`; 200 from expired returns to `ready`.
5. Copy table exactly as spec D6 (plain language; no Stripe or decline code text; no contact address invented).
6. A11y: `<h1 tabindex="-1">` per state, focused via `tick()` after every state change except the first; `role="status"` for neutral states, `role="alert"` for `failed`/`invalid`/`retry`; `aria-busy` on the button while confirming; `<dl>` for race, spot, amount, deadline; buttons `min-h-11`; classes only from `ui-classes.ts` (`CARD_BOLD_CLASS`, `PRIMARY_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `BANNER_*`, `EYEBROW_CLASS`, `LINK_CLASS`); zone via `BODY_ZONE_LABELS[zone as BodyZone] ?? zone`; amount via `formatCents`; deadline via `formatDeadline(deadlineAt, { timeZone })`.
7. The token is used only as the argument to `openSession`; never rendered, never logged.

Spec (fake timers, fake api/loader objects typed with the interfaces, nested `describe('when ...')`):
- [ ] `when the session opens`: shows race, spot label, amount, formatted deadline, countdown, button name includes amount.
- [ ] `when Stripe is not configured`: unconfigured copy, no button.
- [ ] `when the Stripe load fails then succeeds on retry`.
- [ ] `when the backend answers 401 / 410 / 409 / 429 / 502 / network error`: each state heading and action; 409 "Check again" re-POSTs; 429 "Try again" re-POSTs.
- [ ] `when the bidder confirms`: `confirming` disabled and busy; success -> submitted; `processing` -> submitted; `confirm` called once for a double click, with secret and payment method id.
- [ ] `when the bank declines`: failed copy, button re-enabled, retry succeeds.
- [ ] `when authentication fails`: its copy; `when the intent is no longer open`: closed state; `when Stripe is unavailable`: unavailable copy.
- [ ] `when the deadline passes`: advance fake timers past `deadlineAt` -> expired (button gone); "Check again" with 410 stays expired; with 200 and a later deadline returns to ready; not interrupted while confirming.
- [ ] `focus`: heading focused after a state change.
- [ ] `secrecy`: spy on `console.log/info/warn/error/debug` and assert none receives the token or client secret; `document.body.innerHTML` contains neither.
- [ ] Fail, implement, pass. Stage.

### Task 8: route + page spec (~85 lines)

Files: create `web/src/routes/pay/[token]/+page.ts`, `+page.svelte`, `pay-page.spec.ts`.

`+page.ts`:
```ts
import type { PageLoad } from './$types';
export const ssr = false;
export const load: PageLoad = ({ params }) => ({ token: params.token });
```
`+page.svelte`: builds `createPaymentRecoveryApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', fetch)` and `createPaymentConfirmLoader(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY)` once; `<svelte:head>` with `<title>Confirm your payment | Hyrox Sponsor</title>`, `<meta name="robots" content="noindex, nofollow, noarchive" />`, `<meta name="referrer" content="no-referrer" />`; renders the panel wrapped in a `max-w-md` container.

- [ ] Spec (pattern of `routes/auctions/[auctionId]/auction-page.spec.ts`: `vi.mock` the two factory modules): `load` returns `{ token }` and module exports `ssr === false`; rendering with `data: { token: 't' }` issues exactly one `openSession('t')`; head contains robots and referrer metas.
- [ ] Fail, implement, pass. Run the whole web suite `cd web && npx vitest run` and `npx svelte-check --tsconfig ./tsconfig.json`; the repo verify script (`npm run verify` at root, see HYR-35) must pass. Stage.

### Task 9: docs and deploy config (~40 lines)

Files: modify `README.md`, `docs/runbooks/pre-deploy-checklist.md`, `docs/runbooks/stripe-launch-checklist.md`. No other deploy config exists (no Railway manifest; `.env.example` already has the commented `PAYMENT_RECOVERY_BASE_URL`). Do not invent infra.

- [ ] README: new "Payment recovery page (HYR-125)" section after "Payment recovery session (HYR-70)": route, browser-only session, required web env `VITE_API_BASE_URL`, `VITE_STRIPE_PUBLISHABLE_KEY`, `CORS_ORIGINS` includes the web origin, set `PAYMENT_RECOVERY_BASE_URL` to the web origin (no trailing slash) to switch recovery on, headers sent on `/pay/*`, do not capture access-log paths for `/pay/*`, failure copy is retry-same-card only.
- [ ] pre-deploy-checklist row: "Set to the web origin once `/pay` is deployed and stripe-launch-checklist A4 chose recovery on; unset means recovery off". Add `/pay/*` access-log note to section 3 (web) if a suitable row exists; otherwise one new row.
- [ ] stripe-launch-checklist A4 and C7: replace "HYR-70 slice F (web `/pay` page)" with "the `/pay` page (HYR-125)".
- [ ] Stage.

### Task 10: screenshot run (no repo code; images committed subset)

Tooling lives in the gitignored `.context/` (excluded via the main repo's `.git/info/exclude`); Playwright is not added to any `package.json`.

- [ ] Copy `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/mock-api/server.mjs` to `<worktree>/.context/tmp/mock-api/server.mjs`. Extend with `POST /payment-recoveries/session`, state by `body.token`: `ready` -> 200 `{ amountCents: 125_000, zone: 'LEFT_QUAD', raceName: 'Hyrox Paris', deadlineAt: +23h, clientSecret: 'pi_mock_secret_mock', paymentMethodId: 'pm_mock' }`; `soon` -> deadline +6 s (expiry shot); `closed` -> 410 `recovery_closed`; `invalid` -> 401 `recovery_token_invalid`; `busy` -> 409 `payment_not_confirmable`; `throttled` -> 429; `down` -> 502 `stripe_unavailable`; otherwise 401. Check the valid zone string against `@hyrox-sponsor/shared/body-zone`.
- [ ] Start mock on port 3101 (`MOCK_PORT=3101`) and web with `VITE_API_BASE_URL=http://localhost:3101 VITE_STRIPE_PUBLISHABLE_KEY=pk_test_screens npx vite dev --port 5181 --strictPort --host localhost` (different ports from the montpellier instance). Mirror `start.sh`/`start-web.sh` there.
- [ ] Playwright script `.context/tmp/pw/pay.mjs`, run with the existing install (`node_modules/playwright` 1.66.1 in the montpellier `pw` dir; import by absolute path or copy that dir; run `npx playwright install chromium` only if the cached Chromium revision does not match). Intercept `page.route('https://js.stripe.com/**', route => route.fulfill({ contentType: 'text/javascript', body: STUB }))` where `STUB` defines `window.Stripe = () => ({ confirmCardPayment: async () => window.__pay })`, and `page.addInitScript` sets `window.__pay` per scenario: success `{ paymentIntent: { status: 'succeeded' } }`, decline `{ error: { type: 'card_error', code: 'card_declined' } }`, auth failure `{ error: { type: 'card_error', code: 'payment_intent_authentication_failure' } }`, closed `{ error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state' } }`.
- [ ] Shots at 1280x900 and 390x844 into `.context/screenshots/pay/`: ready, confirming (stub never resolves), submitted, declined, authentication failed, expired (`soon` token plus wait), closed, invalid, busy, throttled, unavailable (`down`), unconfigured (second vite run without the key, or skip and say so). Also assert via `page.request` that `GET /pay/ready` carries `x-robots-tag`, `referrer-policy: no-referrer`, `cache-control: no-store`, and that the console has no errors and the token never appears in any logged console message. Keyboard pass: Tab reaches the confirm button, Enter confirms, focus lands on the new heading.
- [ ] Review images, fix visual defects (contrast, wrap at 390 px, 44 px target), then copy the subset (ready, submitted, declined, closed at desktop and mobile; about 8 files) to `docs/qa/pay/` following `docs/qa/auction/` naming. Stage with PR B.

## Verification before handoff

`cd web && npx vitest run` green; `npx svelte-check --tsconfig ./tsconfig.json` clean; root `npm run verify` (as used by `.githooks`) clean; no console output with token; `git status` shows staged changes only, nothing committed. Move Linear HYR-125 to In Progress at start and In Review when staged (user's rule). Branch is already `djibouti/hyr-125-pay-page`; rename to `hyr-125` before the first push (user's rule) and never after a PR exists.

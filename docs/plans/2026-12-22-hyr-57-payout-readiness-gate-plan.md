# HYR-57 Payout-Readiness Gate Implementation Plan

> For agentic workers: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax. Follow TDD: failing test, minimal code, pass, stage. Do not commit; stage and stop for `/crit` (user rule). Conventional commits when the user approves committing.

**Goal:** An athlete whose Connect status is not `READY` cannot have auctions opened. `SCHEDULED` auctions open on the first tick after they become `READY` (existing late-open behaviour), or end as `NO_SALE` at `closeAt` (existing close behaviour). A web banner tells the athlete why.

**Spec:** `docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md` (decisions D 3.1 to 3.7).

**Architecture:** One plain-data Prisma where-fragment `PAYOUT_READY_ATHLETE` in `src/connect/`, consumed by the existing `OpenAuctionsUsecaseDb` (`findDue` and `markOpen`). No schema change, env var, endpoint or service change. Web adds one banner component driven by the existing `GET /athletes/me/connect/status`.

**Conventions to honor (repo CLAUDE.md and user globals):** explicit return types, no single-letter names, blank line before `if`/`for`/`return`, no inline `if`, nested `describe` per condition with short `it` titles, snake_case error codes, numeric separators on 5+ digit literals, no barrel files, no comments unless the why is non-obvious, exact-pinned deps (none added), no `!!`.

## Ticket split (PR budget: 800 lines max)

Total estimate about 470 lines. Under the cap but it spans two layers, so split:

| PR | Layer | Est. lines | Depends on | Notes |
|---|---|---|---|---|
| PR0 docs | docs | about 70 changed lines plus the spec and plan files | none | spec, plan, HYR-24 D3/O3, launch checklist E1 |
| PR1 gate at open | backend | about 190 | PR0 | tasks B1 to B4 |
| PR2 payout banner | web | about 210 | PR0 | tasks W1 to W4, parallel to PR1 |

PR1 and PR2 are independent (no API contract change). Deploy order: PR2 first or together with PR1, otherwise athletes see auctions not opening with no explanation.

Follow-up tickets (not in this plan): F1 to F10 in spec section 10.

---

## Task B1 (backend): payout-ready fragment and fixture helper

**Files:**
- Create: `src/connect/payout-ready-athlete.ts`
- Create: `src/connect/payout-ready-athlete.spec.ts` (shape guard only, see step 1)
- Modify: `src/testing/fixture-utilities.ts` (add `createPayoutReadyAthlete`)

- [ ] Step 1: Write the spec first. One test list: the exported object has exactly the keys `isBanned: false`, `stripeConnectAccountId: { not: null }`, `stripeConnectDetailsSubmitted: true`, `stripeConnectPayoutsEnabled: true`. Title nesting: `describe('PAYOUT_READY_ATHLETE')` then `it('requires an unbanned athlete with a submitted, payouts-enabled Connect account')`. Run it, see it fail (module missing).
- [ ] Step 2: Create `src/connect/payout-ready-athlete.ts` exporting `PAYOUT_READY_ATHLETE` as an `as const` plain object (no Prisma import). One short comment: must stay equivalent to `connectStatus(...) === 'READY'`, proven by `open-auctions.usecase.db.int.spec.ts`.
- [ ] Step 3: In `src/testing/fixture-utilities.ts` add `createPayoutReadyAthlete(prisma, overrides = {})` delegating to `createAthlete` with `stripeConnectAccountId: 'acct_' + uniqueSuffix()`, `stripeConnectDetailsSubmitted: true`, `stripeConnectPayoutsEnabled: true`, then `...overrides`. Explicit return type `Promise<Athlete>`.
- [ ] Step 4: Run `npx vitest run src/connect/payout-ready-athlete.spec.ts`, expect pass. Stage.

Est: about 40 lines.

## Task B2 (backend): gate the open query and compare-and-set

**Files:**
- Modify: `src/auctions/usecases/open-auctions/open-auctions.usecase.db.ts`
- Modify: `src/auctions/usecases/open-auctions/open-auctions.usecase.db.spec.ts`

- [ ] Step 1: Update the spec first. Replace the local `openableEntry` constant with `{ verificationStatus: 'VERIFIED', athlete: PAYOUT_READY_ATHLETE }` imported from `src/connect/payout-ready-athlete.ts`. Keep every existing `it`. Titles: `filters to scheduled, due, verified, payout-ready auctions` (rename from "unbanned"), and the `markOpen` compare-and-set case asserts the same fragment. Run `npx vitest run src/auctions/usecases/open-auctions/open-auctions.usecase.db.spec.ts`, expect failures on the where clause.
- [ ] Step 2: In `open-auctions.usecase.db.ts` change `OPENABLE_ENTRY` to `{ verificationStatus: 'VERIFIED', athlete: PAYOUT_READY_ATHLETE } as const`. Nothing else changes (usecase, module, scheduler untouched).
- [ ] Step 3: Re-run the db spec and `open-auctions.usecase.spec.ts` (db mocked, must stay green). Stage.

Est: about 25 lines.

## Task B3 (backend): integration proof of equivalence with `connectStatus`

**Files:**
- Modify: `src/auctions/usecases/open-auctions/open-auctions.usecase.db.int.spec.ts`

- [ ] Step 1: Switch the existing cursor-paging case to build its auctions with a payout-ready athlete (`createPayoutReadyAthlete` then `createAuction(prisma, { athleteId, status: 'SCHEDULED', ... })`). Confirm via the fixture signature (`src/testing/fixture-utilities.ts` line about 44: `overrides.athleteId`). It must still pass.
- [ ] Step 2: Add `describe('when the athlete is not ready for payouts')` with a table over the three non-ready statuses, built from athlete columns: `NOT_STARTED` (no account id), `INCOMPLETE` (account id, details false), `RESTRICTED` (account id, details true, payouts false). For each: `findDue` returns none and `markOpen` returns count 0. `it('is not returned by findDue')` and `it('is not opened by markOpen')`.
- [ ] Step 3: Add `describe('when the athlete is ready for payouts')`: `findDue` returns it, `markOpen` returns 1 and the row is `OPEN` with the passed `floorPriceCents`.
- [ ] Step 4: Add `describe('when the athlete becomes ready after the auction was due')`: first `findDue` is empty, then `prisma.athlete.update` sets the three columns, second `findDue` returns the auction.
- [ ] Step 5: Add `describe('when the athlete is ready but banned')`: not returned.
- [ ] Step 6: Add the equivalence guard: for each of the four statuses assert `(await findDue(...)).length === 1` iff `connectStatus(athleteRow) === 'READY'` using the real `connectStatus` from `src/connect/connect-status.ts` applied to the created athlete row.
- [ ] Step 7: Run `npm run test:int -- src/auctions/usecases/open-auctions` (check `package.json` for the exact int script and `TEST_ADMIN_DATABASE_URL`, port 5435). Expect pass. If Postgres is unreachable locally, say so in the hand-off rather than claiming pass (spec is `skipIf`). Stage.

Est: about 90 lines.

## Task B4 (backend and docs): other fixtures, QA seeds and docs

**Files:**
- Modify: any other spec or QA script that opens auctions through `OpenAuctionsUsecaseDb` or the lifecycle tick with a default athlete. Search with `grep -rn "runLifecycleTick\|OpenAuctionsUsecase" src docs/qa --include=*.ts --include=*.md`. Specs that insert `status: 'OPEN'` directly (for example `place-bid.usecase.int.spec.ts`) are unaffected and must not be changed.
- Modify: `docs/qa/*` seed instructions for opening auctions (set the three Connect columns, or onboard in Stripe test mode).
- Modify: `docs/specs/2026-12-14-hyr-24-stripe-production-review-design.md` (D3 line: replace "no gate at auction open" with a pointer to the HYR-57 spec; O3 note: residual regress case only).
- Modify: `docs/runbooks/stripe-launch-checklist.md` row E1: reword to the residual regress-after-open case and reference F3.
- Modify: `docs/runbooks/payment-job-alerts.md` (one sentence: auctions held at `SCHEDULED` by the payout gate are not an alert until F5).

- [ ] Step 1: Run the repo's default unit suite and integration suite for the auctions folder, fix any spec that depended on an unready athlete opening. Expected: none outside B3.
- [ ] Step 2: Edit the docs above. No more than about 40 changed lines.
- [ ] Step 3: Run the repo verify script (see `package.json` `verify`, HYR-35) and expect green. Stage and stop.

Est: about 35 lines.

PR1 total: about 190 lines.

---

## Task W1 (web): copy module

**Files:**
- Create: `web/src/lib/connect/payout-gate-copy.ts`
- Create: `web/src/lib/connect/payout-gate-copy.spec.ts`

- [ ] Step 1: Spec first. `describe('payoutGateMessage')` with nested `describe` per status. `READY` returns `null` for every context. `NOT_STARTED`, `INCOMPLETE`, `RESTRICTED` return the exact strings from spec section 3.4. For `context: 'proofs'` the message ends with the added sentence "You cannot be paid for an approved proof until payouts are set up."
- [ ] Step 2: Implement `payoutGateMessage(status: ConnectStatus, context: PayoutGateContext): string | null` with `PayoutGateContext = 'entries' | 'proofs' | 'home'`. Import `ConnectStatus` from `./connect-api.ts`. Run `npm --workspace web test -- payout-gate-copy` (check the web test script name in `web/package.json`). Stage.

Est: about 70 lines.

## Task W2 (web): banner component

**Files:**
- Create: `web/src/lib/connect/PayoutGateBanner.svelte`
- Create: `web/src/lib/connect/PayoutGateBanner.spec.ts`

- [ ] Step 1: Spec first, modeled on `PayoutsPanel.spec.ts` (mocked `ConnectApi`, `render` from `@testing-library/svelte`). Cases, each its own `describe`: `when status is NOT_STARTED` shows the message and a link with `href="/account/payouts"`; `INCOMPLETE`; `RESTRICTED`; `when status is READY` renders nothing; `when the status request fails` renders nothing (no error text); `while the status request is pending` renders nothing; `when context is proofs` shows the proofs sentence.
- [ ] Step 2: Implement with Svelte 5 runes as in `PayoutsPanel.svelte`: props `{ api: ConnectApi; context: PayoutGateContext }`, `$state` for the status, fetch on mount, `role="status"`, amber styling consistent with the `INCOMPLETE` badge classes. No retries or polling.
- [ ] Step 3: Run the component spec, expect pass. Stage.

Est: about 90 lines.

## Task W3 (web): wire into pages

**Files:**
- Modify: `web/src/routes/account/entries/+page.svelte`
- Modify: `web/src/routes/account/proofs/+page.svelte`
- Modify: `web/src/routes/+page.svelte` (authenticated branch only, above the links)
- Modify: `web/src/routes/account/payouts/+page.svelte` (one intro sentence only)
- Create or modify the page specs that exist for these routes (only `athletes` and `account/profile` have page specs today; add `web/src/routes/account/entries/entries-page.spec.ts` only if a simple pattern exists, otherwise cover wiring by the banner spec and a manual check)

- [ ] Step 1: In each page, create `const connectApi = authedConnectApi();` and render `<PayoutGateBanner api={connectApi} context="..." />` inside the page header block, below the title. Do not add the banner to anonymous or loading states on the home page.
- [ ] Step 2: Extend the `/account/payouts` intro paragraph with "Your auctions open only after payouts are set up."
- [ ] Step 3: Run the web type check and unit tests (`npm --workspace web run check`, `npm --workspace web test`, exact names in `web/package.json`). Stage.

Est: about 35 lines.

## Task W4 (web): manual QA

- [ ] Step 1: Run `/run` flow against the local backend (port 5435 DB). Log in as an athlete with no Connect account: banner shows on home, `/account/entries`, `/account/proofs`. Set the three Connect columns in the database, reload: banners disappear. Report what was seen, do not claim unrun checks.

Est: 0 lines.

PR2 total: about 195 lines.

---

## Hand-off checks (for the coordinator)

- Backend and web slices are independent: dispatch `backend-builder` (B1 to B4) and `frontend-builder` (W1 to W4) in parallel. Merge order or release order: web first.
- No new dependencies, no migration, no env var, no API contract change.
- After building, `qa-verifier` should run: unit suites for `src/connect`, `src/auctions/usecases/open-auctions`, web `lib/connect`; the open-auctions int spec on a reachable Postgres; the repo verify script.
- Suggest `/show-me` to the user only if the diff turns out larger than the estimate.

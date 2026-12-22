# HYR-24 Stripe Connect production and compliance review - design

Ticket: HYR-24 (M6 Launch Hardening, no description). Date: 2026-12-14. Plan: `docs/plans/2026-12-14-hyr-24-stripe-production-review-plan.md`. Launch checklist for the non-code items: `docs/runbooks/stripe-launch-checklist.md`.

## 1. Goal and approach

Audit the shipped Stripe code (HYR-1 setup, HYR-10/11 holds, HYR-12 close capture, HYR-14 payouts, HYR-15 refunds, HYR-19 disputes, HYR-69/70/75 recovery, HYR-71/73 reconciliation, HYR-74 earlier-charge wait, webhooks, env vars) against what going live with real money needs. Output: a short list of code gaps worth fixing before launch (small slices), and a checklist for everything that is dashboard, legal, tax or policy work.

This is an audit of the repo plus the memory notes. Nothing was run against Stripe (no `sk_test` key was available to the audit), so every Stripe behavior claim below is either read from the code or labeled **[unverified]**. Slice S6 turns the unverified claims into a repeatable sandbox script.

Out of scope: building the web bid form, the web `/pay` recovery page (HYR-70 slice F), staff roles (HYR-74 F1), non-US athletes, payment methods other than card, replacing Express with Accounts v2.

## 2. What exists (confirmed by reading code)

| Area | State |
|---|---|
| Account type | Express, `country: 'US'`, `business_type: 'individual'`, `transfers` capability only, payout schedule `daily` (`src/stripe/stripe.adapter.ts`). |
| Charge model | Separate charges and transfers. Bid hold = manual-capture PaymentIntent per bid; captured at auction close (HYR-12); Transfer after proof approval with `source_transaction` and `transfer_group: auction:<id>`, deterministic idempotency (HYR-14). |
| API version | Pinned `2026-10-28.endive`, 2 network retries, 20 s timeout. |
| Webhooks | Two endpoints/secrets (platform, connect), signature verified, event log with 60 s lease, released on handler failure. Handlers: `account.updated`, `setup_intent.succeeded`, `payment_intent.succeeded|canceled|payment_failed`. |
| Env | `STRIPE_SECRET_KEY` (`sk_`/`rk_`), two distinct `whsec_`, return/refresh URLs, fail-closed at boot. |
| Payout gate | Payout needs verified email, not banned, account id, `detailsSubmitted`, `payoutsEnabled` (DB flags). Otherwise the auction stays `PROOF_APPROVED`, trips `payout_stuck` after 24 h. The HYR-57 spec later added a gate at auction open (`docs/specs/2026-12-22-hyr-57-payout-readiness-gate-design.md`); this payout gate stays as the backstop. |
| Reconciliation | Hourly sweep cancels orphan holds; duplicate/stray charges are log-only. Double-charge guard before a retried close charge (HYR-71). |
| Monitoring | In-process `job_alert` log lines (HYR-25), no delivery platform. |
| Runbooks | `docs/runbooks/stripe-connect-setup.md`, `payment-job-alerts.md`. |

## 3. Findings

Severity: **B** = blocks live launch, **H** = should fix before launch, **M** = fix soon after, **O** = operational only (no code).

### 3.1 Code-actionable

| ID | Sev | Finding | Slice |
|---|---|---|---|
| F1 | B | No test/live mode guard. A live key with a test webhook secret (or the reverse) boots fine. Webhook events are not checked for `livemode`, so a test-mode event posted to a live endpoint (or test data in a shared DB, README line 226 already warns) is processed. The API version of incoming events is not compared to the pinned one. | S1 |
| F2 | B | No Stripe chargeback handling. `charge.dispute.*` is not subscribed or handled; the only dispute awareness is `IntentSnapshot.disputed`, read on demand during settlement. The platform carries chargeback liability on Express. A chargeback on a captured charge surfaces nowhere until someone looks in the dashboard (Stripe's evidence window is short, usually about 7-21 days; **[unverified]** exact days). | S2 |
| F3 | B | Payout does not look at the charge before transferring. Between capture (close, day -5) and payout (after proof, about race day + 2 to 10) the charge can be refunded or disputed in Stripe and the Transfer still goes out from the platform balance. Payout already reads `captured.paymentIntentId`; `StripeGateway.retrieveIntent` already returns `refundedCents` and `disputed`. | S3 |
| F4 | H | HYR-55: `account.updated` is the only sync path for payout readiness. A dropped or failed delivery (event log releases the claim, but Stripe stops retrying after about 3 days) leaves the athlete `RESTRICTED` or `INCOMPLETE` in the DB although Stripe says ready. Payout then waits on stale flags, and the athlete sees "restricted" with no recovery path. Opposite staleness (DB says READY, Stripe restricted later) is already safe because Transfer refusals map to `destination_not_ready`. | S4 |
| F5 | H | Capture-at-close assumes the bid-time hold is still capturable. Bidding opens day -12 and closes day -5, so the oldest hold is about 7 days old at the settle tick, which is the standard card authorization window (**[unverified]** for each card network; extended-auth cards differ). When the hold has lapsed the code falls back to a fresh off-session charge (correct, HYR-12 S2) but that path has a higher SCA/decline rate and nobody can see how often it runs. | S5 |
| F6 | H | Everything marked **[unverified]** in specs and memory is untested against Stripe: `paymentIntents.list` sees just-created intents (HYR-71 guard), `stripe listen` secret behavior, `disputed` flag after a won dispute (HYR-74), PI reusability after off-session SCA failure (HYR-70 spike), Express account creation still accepted for a new platform (HYR-56), `daily` schedule on Express, `capture_before` populated. | S6 |
| F7 | M | Restricted key (`rk_`) permission list is described as "PaymentIntents and Charges read" but the adapter also writes PaymentIntents, Customers, SetupIntents, Accounts, AccountLinks, Transfers, Refunds, and reads Disputes after S2/S3. Nobody can create a correct restricted key from the docs. | S7 |
| F8 | M | `transfersActive` (the `transfers` capability) is read into the snapshot but never persisted or used; payout gates on `payoutsEnabled`. For separate charges and transfers the capability that matters for a Transfer is `transfers`, not payouts. Currently safe because a Transfer to an account without the capability returns `insufficient_capabilities_for_transfer`, mapped to `destination_not_ready`. | follow-up ticket (no slice) |
| F9 | M | After-payout reversals (chargeback lost or refund after the Transfer) have no code path: no transfer reversal, no clawback ledger. | follow-up ticket; S7 documents the manual procedure |
| F10 | M | Stray/duplicate-charge logs repeat hourly (HYR-73 noise) and delivery of any alert is not built (infra HYR-32). Not Stripe-specific. | already ticketed elsewhere |

### 3.2 Operational or legal (no code), full list in the launch checklist

Stripe live-mode platform review and business-category approval (an auction that holds money until proof is delivered, check Stripe's restricted-businesses and Connect terms on holding funds); money-transmitter / escrow classification (legal); live webhook endpoints and the event subscriptions; statement descriptor; receipt and customer email settings; Radar and 3DS rules; Connect branding, support contact, Terms and Privacy URLs in the platform profile; tax reporting for athlete payouts (US 1099-K or 1099-NEC responsibility, and whether Stripe's Connect tax reporting add-on applies, **[unverified]**); who pays Stripe fees and Connect account/payout fees against the 15% commission with the $5 floor (margin check, **[unverified]** current pricing); chargeback evidence process and owner; the refund-after-payout policy; unpayable-athlete policy (HYR-57); dashboard alerting for webhook failures; key rotation and who holds the keys; API-version upgrade process; ToS and Privacy copy (placeholder, owner decided to launch without lawyer review in HYR-23, noted in the checklist, not reopened here).

### 3.3 Already resolved or answered by existing code

- HYR-57 payout-readiness gate: decided in the HYR-57 spec (gate at auction open), see decision D3.
- Hold about 14 d vs 7 d window (HYR-1 note): superseded by capture-at-close (HYR-11 D1, HYR-12). Residual risk is F5.
- Idempotency of transfer, refund, capture, close charge: present, deterministic keys.
- Double webhook delivery: event log with lease.
- Email verification before onboarding: done (HYR-14).
- SCA at close: HYR-70/75 shipped behind `PAYMENT_RECOVERY_BASE_URL` (recovery is off when unset). See decision D5; this ticket does not build the `/pay` page.

## 4. Design decisions (made on planner judgment, flagged for approval)

D1. **Mode guard is explicit.** New required env `STRIPE_MODE` = `test` | `live`. Boot fails (`env_invalid`, code `stripe_mode_mismatch`) unless the key prefix (`sk_test_`/`rk_test_` vs `sk_live_`/`rk_live_`) matches. Webhook events whose `livemode` disagrees with `STRIPE_MODE` are acknowledged with 200 and dropped with a `warn` (not 4xx, so Stripe does not retry or disable the endpoint). Event `api_version` differing from the pinned version logs `warn` once per version, does not reject. Required rather than optional because a guard that is off by default is not a guard; cost is one new var in every environment, same pattern as HYR-1.
D2. **Chargebacks: detect and alert, do not automate money.** Subscribe `charge.dispute.created`, `charge.dispute.closed` (and `charge.dispute.updated` for evidence-due changes) on the platform endpoint. Handler logs coded lines (`stripe_dispute_opened`, `stripe_dispute_closed`) with the intent id, auction id from metadata when present, amount, evidence due date, and whether the auction has already been paid out. No schema change. Alert rules and a runbook cover the human steps. Auto-reversal and ledger entries are F9, ticketed separately.
D3. **Payout gate on charge state, no gate at bidding.** Before the Transfer, payout calls `retrieveIntent`. Refunded (`refundedCents > 0`) or open/lost dispute: do not transfer, leave `PROOF_APPROVED`, log `payout_blocked_charge_disputed` or `payout_blocked_charge_refunded` at error, release the claim so it does not hammer Stripe every 5 minutes (existing `ineligible` path semantics). A **won** dispute must not block forever: the adapter reports dispute status (`open`, `lost`, `won`), only `open` and `lost` block. The mapping from Stripe dispute status is **[unverified]**, S6 checks it. Superseded: athlete payout readiness is now gated at auction open, see the HYR-57 spec.
D4. **Readiness reconcile is a sweep, reusing `ConnectService.syncReadiness`.** Hourly in the existing reconciliation task family: athletes with a Connect account id and (not READY, or `stripe_connect_synced_at` older than 24 h and a `PROOF_APPROVED` auction waiting), capped per run, oldest sync first. No schema change (`stripe_connect_synced_at` and the stale-write guard exist).
D5. **SCA recovery stays out of this ticket.** It is a launch decision, not a HYR-24 deliverable: either launch with recovery off (an `authentication_required` close charge fails the bid and falls to the runner-up, HYR-69) or finish HYR-70 slice F first. Listed in the checklist as a go/no-go decision with that trade-off.
D6. **Observability for the hold fallback is a log code, not a probe.** `settlement_hold_fallback_charge` (log level) when the hold is not capturable and a fresh charge is made, plus a README/runbook line on watching its rate during the first auctions. A DB probe cannot see it (the outcome is the same), and a re-auth job was rejected in HYR-11.
D7. **Sandbox smoke script is operator-run, not CI.** `npm run stripe:smoke` against a test key, prints pass/fail per unverified claim. CI has no Stripe key and adding one is not worth it for a launch-time check.
D8. **Express stays.** The HYR-56 spike reduces to one assertion in S6 (account creation accepted with the current pinned API version). If it fails, a new ticket maps `createExpressAccount` to the equivalent controller properties; no speculative rewrite now.

## 5. Open decisions for the owner

O1. Approve D1 (new required `STRIPE_MODE`) or prefer deriving mode from key prefix alone (no new env, but then the guard only covers webhook events, not wrong-secret pairs).
O2. D3: is blocking payout on a refunded or open/lost-disputed charge the policy you want, with staff handling the exit by hand until F9?
O3. Unpayable-athlete policy (HYR-57 residual: only an athlete who regresses from READY after the auction opened): how long a `PROOF_APPROVED` auction may wait for the athlete to finish onboarding before the bidder is refunded (suggest 60 days; chargeback window is about 120 days and refunds expire around 180 days, **[unverified]**). Policy only here; code, if wanted, is a new ticket.
O4. D5 launch path for SCA (recovery off vs wait for the `/pay` page).
O5. Whether S6 (smoke script) should be a slice here or you will run the checks by hand from the checklist.

## 6. Size and split

Total about 1,400-1,700 lines including tests and docs, over the 800 cap, so it ships as 8 slices, each independently mergeable, one layer and one actor. Detail and per-slice estimates in the plan. All backend or docs, no web slice.

## 7. Testing

Unit tests per slice (Vitest, nested `describe` per condition, fake gateway). Integration tests only where a slice touches the DB (S4 sweep query). Stripe behavior itself is only checked by S6, by an operator, with a test key.

## 8. Follow-up tickets to file (not built here)

F8 persist/use `transfers` capability; F9 transfer reversal and clawback ledger on lost chargeback or post-payout refund; staff list endpoint for blocked payouts (pairs with HYR-74 F4); reminder email for `PROOF_APPROVED` athletes who are not READY (HYR-14 follow-up); HYR-70 slice F web `/pay` page; web bid form with authorization disclosure; payout and reconciliation alert delivery (HYR-32).

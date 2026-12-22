# Stripe live launch checklist (HYR-24)

Spec: `docs/specs/2026-12-14-hyr-24-stripe-production-review-design.md`. Setup details: `docs/runbooks/stripe-connect-setup.md`. Alerts: `docs/runbooks/payment-job-alerts.md`.

Legend: **[unverified]** not confirmed against current Stripe docs or a live dashboard; check before relying on it. Each item has an owner column to fill in. Status notes mark what the HYR-24 code and docs slices closed; operational steps stay open. "Code" means a HYR-24 slice closes it, shown as S1-S7 in the spec plan. Nothing here is legal or tax advice.

## A. Go/no-go gates (all must be decided before the first real charge)

| # | Item | Owner | Status |
|---|---|---|---|
| A1 | Stripe approves the live platform (Connect live-mode review, platform profile, business description). Do not promise a date from code completion. | | |
| A2 | Stripe confirms the business model is allowed: bidders pre-authorize and later pay for a sponsorship of an athlete, funds are held until proof is approved, then transferred minus 15% commission. Read Stripe's restricted businesses and Connect terms on holding and delaying transfers; ask Stripe support in writing if unclear. [unverified] | | |
| A3 | Legal view on money-transmitter / escrow classification of holding funds from capture (day -5) until transfer (about race day + 2 to 10). Stripe-held vs platform-held funds in this charge model is the question. | | |
| A4 | Decision on SCA recovery: launch with recovery off (`PAYMENT_RECOVERY_BASE_URL` unset; an `authentication_required` close charge fails the bid, runner-up gets it) or wait for HYR-70 slice F (web `/pay` page). | | |
| A5 | Code slices S1-S3 merged and deployed (mode guard, dispute handling, payout charge-state gate). | | Code done (S1-S3); deploy pending |
| A6 | `npm run stripe:smoke` run against test mode (S6) and every FAIL triaged. | | Script done (S6); run pending |

## B. Stripe dashboard, live mode

| # | Item | Owner | Status |
|---|---|---|---|
| B1 | Platform profile, brand name, icon, color, support email/phone/URL, Terms and Privacy URLs set. | | |
| B2 | Live API key created: prefer a restricted key `rk_live_` with the permission table from the setup runbook (S7). Stored in the secret manager only. | | Permission table done (S7) |
| B3 | Two live webhook endpoints (platform, connect) with separate signing secrets; API version set to the adapter's pinned version (`STRIPE_API_VERSION` in `src/stripe/stripe.adapter.ts`). | | |
| B4 | Platform endpoint events after the matching backend deploys: `setup_intent.succeeded`, `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`, and after S2 `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`. Connect endpoint: `account.updated`. Events sent before subscription are not replayed. | | Docs done (S7); subscribe after deploy |
| B5 | Dashboard alert emails for failing webhook endpoints enabled, recipient is a monitored mailbox. | | |
| B6 | Statement descriptor (and short descriptor) set so cardholders recognize the charge; reduces "unrecognized" chargebacks. [unverified: setting location] | | |
| B7 | Customer email settings decided: Stripe receipts on or off (the app sends its own settlement emails). Avoid duplicate or contradictory receipts. | | |
| B8 | Radar: review default rules, decide on 3D Secure request rule for off-session saved cards and for the first bid. Test the effect in test mode first. | | |
| B9 | Connect settings: US only (do not enable cross-border), Express onboarding branding, payout schedule left at default, athlete payout-schedule changes and manual payouts turned off in the Express Dashboard customization (Stripe lets platforms enable them; default state unverified, HYR-56). | | |
| B10 | Connect pricing understood: per-account and per-payout fees, who pays them (platform, in this charge model), and the processing fee on each charge, checked against the 15% commission with the $5 minimum on the smallest bid ($10 floor). Margin must stay positive on a $10 bid after a refund of the processing-fee retention policy (HYR-15). [unverified: current pricing] | | |
| B11 | Dispute settings: evidence-due notifications to a monitored mailbox; the dispute procedure in the alerts runbook (S7) read by whoever answers them. | | Procedure done (S7); mailbox pending |

## C. Deploy configuration (live environment)

| # | Item | Owner | Status |
|---|---|---|---|
| C1 | All required Stripe vars set: `STRIPE_SECRET_KEY` (`sk_live_`/`rk_live_`), `STRIPE_MODE=live` (S1), `STRIPE_PLATFORM_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET` (different values), `STRIPE_CONNECT_RETURN_URL`, `STRIPE_CONNECT_REFRESH_URL` (HTTPS in live mode). | | `STRIPE_MODE` code done (S1); set per env |
| C2 | `WEB_BASE_URL` (no trailing slash), `MAIL_PROVIDER=resend` with `MAIL_FROM` and key, so settlement, payout and recovery emails actually send. | | |
| C3 | `BIDDER_JWT_SECRET`, `JWT_SECRET`, `STAFF_JWT_SECRET` are three different production values. | | |
| C4 | `TRUST_PROXY_HOPS` matches the real proxy count (throttling and webhook source IP assumptions). | | |
| C5 | Test-mode and live-mode data never share a database (the HYR-73 sweep logs test leftovers as strays; the first live run scans 8 days of history). Read the first run's totals before leaving it unattended. | | |
| C6 | `AUCTION_SCHEDULER_ENABLED`, `PAYMENT_RECONCILIATION_ENABLED`, `JOB_MONITOR_ENABLED` set deliberately on exactly the intended instances (N instances means N-fold duplicate alert lines). | | |
| C7 | `PAYMENT_RECOVERY_BASE_URL` set only if A4 chose recovery on and the `/pay` page is deployed. | | |
| C8 | Backend deployed before subscribing any new webhook event; web deployed after backend (strict DTO whitelist). | | |

## D. Monitoring and operations

| # | Item | Owner | Status |
|---|---|---|---|
| D1 | A log platform exists and the alert rules in section 4 of the alerts runbook (plus the S7 additions) are created; at minimum any `job_alert` error, any `stripe_dispute_opened`, missing `job_health` for 15 min. Delivery is infra (HYR-32), not built in this repo. | | Alert rules documented (S7); platform pending |
| D2 | Named on-call for payment alerts and for chargeback evidence deadlines, with a backup. | | |
| D3 | Staff accounts exist for settlement and proof actions (`npm run staff`); money-moving endpoints have no roles yet (HYR-74 F1), so every staff account can move money. Limit who has one. | | |
| D4 | First live auction watched end to end: bid hold, close, settle, proof, payout, with a real small amount in an internal account. Record how often `settlement_hold_fallback_charge` appears (S5): a hold about 7 days old at close may already have lapsed. | | `settlement_hold_fallback_charge` log done (S5); live watch pending |
| D5 | Key rotation procedure written down and rehearsed in test mode: roll the key, roll both webhook secrets, redeploy. | | |
| D6 | Stripe API version upgrade procedure: bump `STRIPE_API_VERSION`, update both endpoints' version, run `stripe:smoke`, deploy. Do not change one without the other. | | `stripe:smoke` done (S6); procedure pending |

## E. Money policy decisions (owner)

| # | Item | Owner | Status |
|---|---|---|---|
| E1 | Residual case only (HYR-57 gates auction open, so this is an athlete who regresses from READY after open; see HYR-57 follow-up F3): how long a `PROOF_APPROVED` auction waits for the athlete to finish Connect onboarding before the bidder is refunded (spec suggests 60 days; chargeback window about 120 days, refunds about 180 days, [unverified]). Today it waits forever and trips `payout_stuck` after 24 h. | | |
| E2 | Refund or chargeback after payout: platform absorbs it unless the Transfer is reversed. Decide when to reverse, and who does it in the dashboard (manual until the F9 follow-up is built). | | Manual reversal procedure documented (S7); F9 automation open |
| E3 | Processing-fee retention on a missed proof deadline refund (2.9% + 30c, HYR-15) is disclosed in the ToS and at bid time. | | |
| E4 | Bid authorization disclosure on the web bid form: the full bid amount is held on the card, up to about 7 days, captured at close if the bid wins, released if outbid. The web bid form is not built yet; this copy must ship with it. | | |
| E5 | Minimum age and eligibility: athletes attest adulthood; confirm this is enough for Stripe's Express KYC (Stripe verifies identity itself). | | |

## F. Tax, KYC and legal

| # | Item | Owner | Status |
|---|---|---|---|
| F1 | Tax reporting for athlete payouts: confirm whether the platform must issue 1099-K or 1099-NEC to US athletes, whether Stripe's Connect tax reporting covers it for Express accounts and at what cost, and what the platform collects (SSN/TIN is collected by Stripe during onboarding). [unverified] Ask a tax advisor. | | |
| F2 | Sales tax or marketplace-facilitator treatment of the commission and of the sponsorship amount. | | |
| F3 | Terms of Service and Privacy Policy copy. Current ToS text is a placeholder; the decision on 2026-10-10 (HYR-23) was to launch without lawyer review and that is not reopened here. Still required: the copy mentions cardholder authorization, refunds, chargeback handling and the 15% commission accurately. | | |
| F4 | Stripe Connected Account Agreement acceptance flows through Stripe-hosted onboarding (Express); confirm the platform's own ToS references it. | | |
| F5 | Data handling: no card data touches the backend (Stripe Elements only; stored: brand, last4, expiry month/year, Stripe ids). Confirm PCI self-assessment type (SAQ A) with Stripe's guidance. [unverified] | | |
| F6 | Record retention for escrow rows, disputes, proofs and Stripe event log versus privacy commitments and Stripe's dispute evidence needs. | | |

## G. Accepted risks (carry into the launch decision)

- Payout blocked indefinitely on a won dispute if Stripe keeps `disputed: true` and S3's status mapping is wrong (S6 checks it).
- Stray and duplicate charges are logged only, never auto-refunded (HYR-71/73); re-logged hourly for 8 days.
- No automatic transfer reversal after payout (F9).
- Staff money endpoints have no roles (HYR-74 F1).
- Alerts are log lines until a delivery platform exists (HYR-32).
- Express is called "legacy" by Stripe; creation was accepted when HYR-1 was built. HYR-56 decided to keep it (`docs/specs/2026-12-14-hyr-56-stripe-connect-account-model-design.md`). Re-check with `stripe:smoke` check 1 before launch, and confirm `POST /v1/accounts` works in live mode (Accounts v1 support policy for new platforms is unverified).

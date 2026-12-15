# HYR-56 Stripe Connect account model: Express vs controller properties vs Accounts v2 - decision

Ticket: HYR-56 (spike). Date: 2026-12-14. Related: HYR-1 (`docs/specs/2026-10-31-hyr-1-stripe-connect-setup-design.md`), HYR-14 (payouts, liability), HYR-24 (`docs/specs/2026-12-14-hyr-24-stripe-production-review-design.md`, decision D8), HYR-49 (`account.updated` sync).

Method: read the repo (adapter, gateway, handler, prior specs) and read Stripe's current docs on 2026-12-14 as markdown from docs.stripe.com. No Stripe account, key or dashboard was used, so nothing below was run against the API. Claims are tagged **[verified-docs]** (stated on a named Stripe docs page that day), **[repo]** (read from our code) or **[unverified]** (not confirmed, needs a sandbox run or a dashboard login).

## 1. Decision

**Keep Express (`type: 'express'`) for launch. No code change. No follow-up implementation ticket now.** Do not move to Accounts v2.

Revisit trigger (any one): account creation is rejected in the sandbox or in live mode, Stripe announces a sunset date for `type`, or product wants a configuration Express cannot give (for example no dashboard for athletes, or Stripe-held losses).

If the trigger fires, the fix is the controller-properties mapping in section 6, a roughly 10-line change inside `StripeAdapter.createExpressAccount`. The port (`StripeGateway`) holds unchanged.

## 2. What "legacy" means here

- Stripe labels Standard, Express and Custom "legacy" and says the pages apply to platforms "that already use" those types. It recommends controller properties or Accounts v2 for new platforms. [verified-docs: connect/accounts, connect/express-accounts]
- Stripe also says migrating to controller properties "is optional", "fully backwards compatible", needs no API version bump, and that platforms using one account type do not need to update. [verified-docs: connect/migrate-to-controller-properties]
- Stripe sets controller properties on every existing and future type-created account automatically. [verified-docs: same page]
- The Express page still documents `POST /v1/accounts` with `type=express` and requires a US platform profile. Nothing says creation is disabled for new platforms. [verified-docs]
- Open risk: "New Connect integrations might need to enable Accounts v1 support before they can use the Accounts v1 API." This is a platform-level policy on `POST /v1/accounts`, so it hits `type: 'express'` and the controller-properties route equally. How and where it is enabled is not on the pages I could read (the linked page is a stub). [verified-docs that the policy exists; **[unverified]** whether our platform is affected and where the switch is]. Only a real `POST /v1/accounts` in live mode answers this.

## 3. Question 1: Express vs controller properties vs Accounts v2

### 3.1 Express expressed as controller properties

| Property | Express by `type` | Express by controller properties |
|---|---|---|
| `controller.stripe_dashboard.type` | `express` | `express` |
| `controller.losses.payments` | `application` | `application` |
| `controller.requirement_collection` | `stripe` | `stripe` |
| `controller.fees.payer` | `application_express` | `application` |

[verified-docs: migrate-to-controller-properties]. The only difference is the `fees.payer` label, which Stripe says affects "fee billing behavior when your platform is using Direct charges". We use separate charges and transfers [repo], so it does not apply. `type` on the account object becomes `none` instead of `express` for controller-created accounts. Our code never reads `account.type` [repo], so accounts of either shape behave the same.

### 3.2 Ownership under our fund flow

Fund flow: customer pays the platform, platform transfers to the athlete after proof [repo, HYR-14]. Stripe's own recommendation for "destination or separate charges and transfers" is Express or embedded dashboard, platform liable for negative balances, platform as fee payer. It says: do not assign Stripe liability for negative balances, "because these charges occur on the platform". [verified-docs: connect/integration-recommendations, connect/risk-management]. That is exactly the Express configuration, so Express is not a legacy compromise here but the recommended shape for this flow.

| Concern | Who owns it with Express | Note |
|---|---|---|
| Onboarding and KYC | Stripe (hosted `account_onboarding`) | `requirement_collection: stripe`. Stripe collects updates when requirements change. [verified-docs] |
| Athlete dashboard | Express Dashboard | Shows balance, payouts, payments. Refunds and disputes controls only if the platform enables them. [verified-docs: connect/express-dashboard] |
| Payment fees | Platform | Separate charges: "Stripe always collects fees from your platform". [verified-docs: connected-account-configuration] |
| Chargebacks and refunds on the bidder charge | Platform, regardless of account model | Charge lives on the platform balance. Stripe says the platform "can't easily recover those funds from connected accounts". This is HYR-14/HYR-24 F9 and is independent of Express vs controller. [verified-docs: integration-recommendations] |
| Negative connected-account balance | Platform | Stripe may hold reserves on the platform balance, and after 180 days negative covers from the platform reserve. [verified-docs: risk-management] |
| Extra Stripe fees | Express carries additional account and payout fees | "Express and Custom accounts are subject to additional fees". Amounts **[unverified]**: the pricing page is JavaScript-rendered and its numbers could not be read. HYR-24 B10 already owns the margin check. |

Switching to `losses.payments: stripe` is not an option: Stripe's own guidance says not to, and it would not move chargeback liability for platform-side charges anyway.

### 3.3 Accounts v2: not now

- v2 is a different API (`/v2/core/accounts`), a new configuration model (`merchant`, `recipient`, `customer`), renamed capability (`stripe_balance.stripe_transfers` instead of `transfers`), required `contact_email`, and `defaults.responsibilities` / `dashboard` that cannot be changed later. [verified-docs: accounts-v2, connected-account-configuration]
- The v2 doc examples use `Stripe-Version: 2026-11-18.preview`. Whether v2 account creation is GA on a stable version for us is **[unverified]**; our pinned version is `2026-10-28.endive`.
- Stripe recommends v2 for new platforms. For us the extra capabilities (accounts as customers, Treasury v2, balance payments) are not needed. Cost: adapter rewrite of create and retrieve mapping plus new tests (about 300-500 lines including `stripe.adapter.spec.ts`) and a second event destination if we want thin events. Gain for launch: none.
- Hard v1 dependency we would hit: none of our current features need v1-only capabilities, so v2 stays possible later. v2 accounts keep working through v1 endpoints and keep emitting v1 `account.updated`. [verified-docs: migrate-integration]

Pushback on moving now: the argument for doing it before launch is that there are zero live connected accounts yet, so there is no mixed fleet to maintain. That is true but the migration page also says existing accounts are untouched either way, and Stripe itself calls migration optional. The gain is cosmetic (a non-legacy label), so I would not spend a PR on it. Revisit only on a trigger from section 1.

## 4. Question 2: existing accounts and the `account.updated` handler (HYR-49)

- Existing connected accounts (all test-mode today; no live accounts exist) are unaffected by keeping Express. Nothing to migrate.
- If we later create new accounts with controller properties, old and new accounts coexist. Stripe states the properties are "fully backwards compatible" and incremental migration is supported. [verified-docs]
- A connected account's dashboard type is immutable. Changing the dashboard model would need a new account per athlete, so a different model for existing athletes is a re-onboarding, not a migration. [verified-docs: migrate-to-controller-properties]. This is the strongest reason to decide the model before the first live athlete onboards, and it supports "Express now".
- `account.updated`: our handler resolves the athlete by account id and re-reads the account with `retrieveAccount` instead of trusting the payload (`ConnectAccountUpdatedHandler`, HYR-1 section 4.7) [repo]. Stripe says v2 accounts still emit v1 `account.updated` on the Connected accounts scope, and v2 accounts can be read through `/v1/accounts` in the v1 structure. [verified-docs: migrate-integration]. So even a later move to v2 needs no handler change to keep readiness in sync. The Connect webhook endpoint (Events from: Connected accounts) stays correct. Thin `v2.core.account.*` events would need a separate destination and are optional.
- Adapter surface that would change on any migration: `createExpressAccount` request body only. `retrieveAccount`, `createOnboardingLink` and `toSnapshot` read `details_submitted`, `payouts_enabled`, `capabilities.transfers`, `requirements.*`, which exist on v1 account objects of every shape.

## 5. Question 3: payout schedule and onboarding link behaviour

### 5.1 Payout schedule

- The real delay is in our flow, not Stripe's schedule: funds sit on the platform balance until the Transfer after proof approval [repo, HYR-1 Q3, HYR-14]. Stripe lists "retain funds in your platform balance" for separate charges and transfers as supported. [verified-docs: payouts-connected-accounts]
- `PAYOUT_SCHEDULE = { interval: 'daily' }` [repo] equals Stripe's default: charges accumulate in the connected balance "and are paid out on a daily rolling basis". [verified-docs]. So the constant is effectively a no-op and Stripe's default applies to an athlete's balance after our Transfer lands.
- Express: the platform can set the payout schedule (comparison table: "Yes"). `daily`, `weekly`, `monthly`, `manual` exist; `manual` stops automatic payouts. [verified-docs: connect/accounts, manage-payout-schedule]
- New: Stripe now documents the Balance Settings API for payout settings and says continuing to use `settings.payouts` on Accounts v1 is fine. [verified-docs: manage-payout-schedule]. Adapter keeps `settings.payouts.schedule`. No change.
- Athlete-controlled schedule: Express Dashboard can let athletes "update their payout schedule (manual vs. automatic) and manually pay themselves out" if the platform enables that feature. [verified-docs: express-dashboard]. This conflicts with the HYR-24 launch checklist B9 text "athletes cannot change it". It does not break escrow (the platform controls when the Transfer happens), but it means an athlete could pick manual and not withdraw, which is their money after transfer. **[unverified]** whether the feature is on by default for a new platform. Decision: set it off in the Express Dashboard customization before launch (checklist B9 updated).
- Not verified: whether `settings.payouts.schedule` is actually accepted at creation for a US individual Express account in the pinned version (HYR-24 S6 smoke check covers it). **[unverified]**

### 5.2 `account_onboarding` link for existing accounts

- `account_update` links cannot be created for accounts "that have access to a Stripe-hosted Dashboard" (Express). `account_onboarding` is the only valid type for our accounts. [verified-docs: api/account_links/create]. So HYR-1's "READY athlete still gets an onboarding link" is not a choice but the only option.
- `account_onboarding` "provides a form for inputting outstanding requirements". What a fully verified Express account sees when it follows such a link (empty form, redirect to return URL, or Express Dashboard) is **[unverified]**. Stripe's alternative for editing details is the Express Dashboard itself ("view and edit personal or business information, bank accounts"). [verified-docs: express-dashboard]. Recommended product behaviour: for `READY` athletes, link to the Express Dashboard (login link) rather than a fresh onboarding link. That is a possible small web/backend change, only needed if testing shows the empty-form experience is bad. Treat as a launch-checklist verification item, not a ticket.
- Links are single use and must only be shown inside the authenticated app. [verified-docs: express-accounts]. Matches HYR-1 (link returned to the authenticated athlete only).
- HTTPS return and refresh URLs required in live mode. [verified-docs: express-accounts] Already in the checklist (C1).

## 6. Fallback if Express creation is refused

Replace the creation body in `StripeAdapter.createExpressAccount`:

```ts
controller: {
  stripe_dashboard: { type: 'express' },
  fees: { payer: 'application' },
  losses: { payments: 'application' },
},
```

and drop `type: 'express'`. Keep `country: 'US'`, `business_type: 'individual'`, `capabilities.transfers`, `settings.payouts.schedule`, `metadata`, idempotency key. The installed SDK (`stripe` 23.1.0) types include `controller.stripe_dashboard` [repo: `node_modules/stripe/cjs/resources/Accounts.d.ts`]. `requirement_collection` defaults to `stripe`, matching Express. Update the adapter spec's request-shape expectations. About 30-60 lines with tests, adapter and its spec only. No port, schema, handler or web change. If creation fails for a platform-policy reason (Accounts v1 support not enabled), neither route works and the fix is a dashboard or Stripe-support action, not code.

## 7. Question 4: live-mode review and runbook "unverified" items

| Item | Status |
|---|---|
| Stripe approval or review before live Connect onboarding, requirements and timing | **[unverified].** No docs page I could read states a review step, criteria or duration. The Express page requires a completed platform profile. Account activation docs describe KYC for the Stripe account owner only. Only a live-mode attempt or Stripe support answers it. Keep launch checklist A1/A2 as go/no-go, ask Stripe in writing, and do not promise a date. |
| Platform profile location | Docs give two URLs: `dashboard.stripe.com/connect/registration` (Express page) and `dashboard.stripe.com/settings/connect/platform-profile` (Connect design guide). [verified-docs that both appear]. Which one a live account lands on is **[unverified]**. |
| Connect settings (branding, per-country onboarding) | `dashboard.stripe.com/account/applications/settings`. [verified-docs: express-accounts] |
| Workbench webhooks | `dashboard.stripe.com/workbench/webhooks`, with "Events from: Your account / Connected accounts". [verified-docs: migrate-integration] |
| Menu path "Dashboard > Connect > Get started" | **[unverified]**. Needs a logged-in dashboard. Prefer the direct URLs above. |
| Signing-secret location on the endpoint page | **[unverified]**. Needs a logged-in dashboard. |
| Live return and refresh URLs HTTPS only | [verified-docs] |
| Express additional fees amounts | **[unverified]**, pricing page not readable without a browser. Owner action in HYR-24 B10. |
| Platform is liable for Express losses and must vet accounts | [verified-docs: express-accounts "Vetting for fraud"] |
| Express available for US platform and US accounts | [verified-docs: express-accounts country list] |
| Accounts v1 support policy for new platforms | **[unverified]** for us, see section 2. |

## 8. Open questions the owner must decide

1. Accept "keep Express, no migration" (recommended), or want the controller-properties form now for label hygiene (cost about one small PR, no functional gain)?
2. Express Dashboard feature set for athletes: allow or disallow athlete payout-schedule changes, manual payouts, refunds and dispute handling (recommended: all off, since charges are on the platform and the platform owns payout timing via the Transfer).
3. For `READY` athletes, should the payouts page offer the Express Dashboard login link instead of a new onboarding link? Decide after a sandbox test shows what the onboarding link does for a finished account.
4. Who contacts Stripe in writing about live-mode Connect approval (checklist A1, A2) and when. This gates launch more than any code decision.

## 9. Follow-ups

- No implementation ticket now. The model decision adds no code.
- Add to HYR-24 S6 smoke script (if built): assert `POST /v1/accounts` with `type: 'express'` succeeds and the returned `controller` equals the table in section 3.1; assert a `READY` account accepts an `account_onboarding` link and record the response. Both are cheap and answer the two biggest unverified claims.
- Conditional ticket (file only if a trigger fires): "Create Connect accounts with controller properties instead of `type: 'express'`", scope per section 6, adapter and adapter spec only, about 60 lines, one PR, no dependency except the trigger.
- Not in scope and not reopened: negative-balance recovery and transfer reversal (HYR-24 F9), non-US athletes, Standard or Custom accounts.

## 10. Doc edits made with this spike

`docs/runbooks/stripe-connect-setup.md` and `docs/runbooks/stripe-launch-checklist.md` were corrected to match section 3 to 7 (legend date, verified and unverified tags, platform profile URL, athlete payout schedule setting). No code changed.

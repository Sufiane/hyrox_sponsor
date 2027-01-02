# Payment and auction job alerts (HYR-25)

Spec: `docs/specs/2026-12-12-hyr-25-job-monitoring-design.md`. This repo emits signals and documents them. Since HYR-103 the job signals, `job_health_probe_failed` and `stripe_dispute_opened` are also pushed to a Slack-compatible webhook when `ALERT_WEBHOOK_URL` is set; see `docs/runbooks/alerting.md`. Log-platform rules (section 4) remain the fallback and the only cover for a missing heartbeat.

## 1. How it works

A monitor task (`src/job-health/`) runs every 5 min on each instance with `JOB_MONITOR_ENABLED=true` (default true, independent of `AUCTION_SCHEDULER_ENABLED`). It runs read-only DB probes and logs:

- Per breached signal, `error` or `warn` by the table below:
  `job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1,a2,a3`
  `count` is the full count. `auctions` is at most 5 ids, oldest first. No PII, amounts or card data.
- One heartbeat per successful run, level `log`:
  `job_health alerts=<n> signals=10`
- On a failed run (database unreachable is the usual cause), level `error`:
  `job_health_probe_failed: <message>`

A breached signal logs again every run, so the log is a timeline. With N instances every alert appears N times per interval. Set `JOB_MONITOR_ENABLED=false` on replicas that should stay quiet.

No heartbeat for 15 min (3 runs) means the monitor or the whole app is down. The tick log is silent when nothing changed, so a dead scheduler shows only through `auction_close_overdue` and the other state signals.

## 2. Signal catalog

| Code | Sev | Condition | Meaning | First response |
|---|---|---|---|---|
| `auction_close_overdue` | error | `OPEN` and `closeAt` older than 15 min | Close job is off or failing | Check `AUCTION_SCHEDULER_ENABLED` on every instance and that the app is up. Read error lines from the tick. |
| `settlement_stuck` | error | `PAYMENT_PENDING` and `closeAt` older than 1 h | Winner not charged an hour after close | See settlement steps below. |
| `settlement_attempts_high` | error | `PAYMENT_PENDING` and `settlement_attempts >= 3` | Repeated transient failures or an unadoptable earlier charge | See settlement steps below. |
| `payment_failed_recent` | warn | `PAYMENT_FAILED` and `updated_at` within 24 h | Terminal payment failure, bidder not yet notified of it | Staff review the auction. No automatic retry. |
| `payout_stuck` | error | `PROOF_APPROVED` and `updated_at` older than 24 h | Approved proof, no transfer | See payout steps below. |
| `payout_attempts_high` | error | `PROOF_APPROVED` and `payout_attempts >= 3` | Repeated payout failures | See payout steps below. |
| `expiry_attempts_high` | error | `AWAITING_PROOF` and `expiry_attempts >= 3` | Refund after a missed deadline keeps failing | Search `expiry deferred` and `refund not ready` for the cause. |
| `expiry_overdue` | error | `AWAITING_PROOF`, deadline older than 1 h, no proof or a `REJECTED` proof | Expiry job should have refunded | Search `expiry deferred`. Check the scheduler is running. |
| `refund_blocked_pending_proof` | warn | `AWAITING_PROOF`, deadline passed, proof `PENDING` | Staff proof review backlog blocks a bidder refund | Clear the proof review queue (HYR-28). |
| `auction_held_payout_gate` | warn | `SCHEDULED`, past `openAt` and before `closeAt`, `VERIFIED` entry, athlete not banned and not payout-ready, `openAt` older than 24 h | Auction cannot open until the athlete finishes payout setup (HYR-57). `count` is the number of held auctions | The athlete must finish Stripe payouts onboarding. The HYR-76 email and the HYR-77 reminders already notify them; no manual send. Check the athlete's state at `/holds` (`GET /athletes/me/connect/holds`) and contact them directly if the hold persists. |

Athletes who are not payout-ready get a single pre-open nudge email at `openAt - 2 days` (notification kind `payout_setup_nudge`, column `race_entries.payout_pre_open_nudged_at`, tick log field `preOpenNudged`, HYR-82). It is not an alert; the hold email (HYR-76) still follows if the athlete ignores it.

Find rows for any signal with the auction ids in the alert line, for example:

```sql
SELECT id, status, outcome, close_at, settlement_attempts, payout_attempts, expiry_attempts, updated_at
FROM auctions WHERE id IN ('<id>');
```

### Settlement (`settlement_stuck`, `settlement_attempts_high`)

1. Read the `Auction <id> settlement deferred (attempt n): ...` lines for the cause.
2. Search for `settlement_earlier_charge_unadoptable` and `payment_reconciliation_duplicate_charge` for that auction.
3. In Stripe, list PaymentIntents for the bidder's customer and compare with the auction.
4. A retry runs automatically every 5 min once the lease lapses. Wait for it unless an earlier charge is unadoptable.
5. Never edit the outcome by hand without checking Stripe first. Escalate to engineering for duplicate charges.

#### Settlement waiting on an earlier charge

List waiting auctions:

```sql
SELECT id, close_at, settlement_attempts, settlement_claimed_at
FROM auctions
WHERE outcome = 'PAYMENT_PENDING' AND settlement_attempts >= 1
ORDER BY close_at;
```

Check Stripe for money held on the intent named in the log, then pick the action:

| Earlier charge in Stripe | Action |
|---|---|
| `processing` | Wait. The deadline (72 hours after the charge was created, or race start if sooner) fails the bid. |
| Refunded, lost dispute, other amount | `fail-payment` |
| Won dispute, funds back with us, otherwise sound | `adopt-charge` |
| Open dispute | Wait for the deadline, or `fail-payment` to drop the bidder now |

```bash
curl -X POST "$API/staff/settlements/<auctionId>/fail-payment" -H "Authorization: Bearer $STAFF_TOKEN"
curl -X POST "$API/staff/settlements/<auctionId>/adopt-charge" -H "Authorization: Bearer $STAFF_TOKEN" \
  -H "Content-Type: application/json" -d '{"paymentIntentId":"pi_..."}'
```

Both return 204. 409 codes:

| Code | Meaning |
|---|---|
| `settlement_not_waiting` | Auction is no longer `CLOSED` and `PAYMENT_PENDING`, or another writer settled it first |
| `settlement_busy` | The settle job holds the lease. Retry in a few minutes |
| `no_earlier_charge` | No earlier close charge found for the winner |
| `charge_still_processing` | Charge is `processing`. Wait |
| `charge_not_failable` | The job handles this charge itself (adoptable or needs authentication) |
| `charge_not_adoptable` | Supplied id is not the earlier charge, or it is not a succeeded, same-amount, unrefunded payment |

Each action logs `settlement_staff_action` with the staff id.

### Payout (`payout_stuck`, `payout_attempts_high`)

1. Search `payout deferred` and `payout blocked` for that auction.
2. `payout blocked` usually means the athlete has not verified email or finished Connect onboarding. The next tick pays out once they do.
3. Otherwise check the Stripe Transfer for the deterministic idempotency key and escalate if it exists but the auction is not `COMPLETED`.
4. Retries bump `updated_at`, so `payout_stuck` can be masked while payouts keep failing. When that happens `payout_attempts_high` is the backstop.
5. Payout-ineligible athletes (for example Connect onboarding unfinished) stay `PROOF_APPROVED` and trip `payout_stuck` after 24 h by design, because the money is owed. They never trip `payout_attempts_high`.
6. Blocked athletes get a reminder email at day 1, 7 and 30 after the earliest approval (notification kind `payout_setup_reminder`, counter `race_entries.payout_reminders_sent`, tick log field `payoutRemindersSent`). The phase runs after the payout phase and stops once the athlete is payout-ready, banned, or nothing is owed.
7. A `payout_stuck` auction older than 30 days has exhausted its reminders: staff must contact the athlete directly.

#### Unpayable athlete policy (HYR-78)

Policy: an approved auction whose athlete cannot be paid HOLDS the payout. There is no auto-refund, no refund tool and no deadline or forfeiture, because the athlete delivered proof and the bidder got what they paid for. The athlete is chased: automatic reminders at day 1, 7 and 30, then staff follow up by hand. Refunds are not a supported action; escalate to product.

`GET /staff/blocked-payouts` lists race entries with an approved auction whose athlete is not payout-ready (oldest first, capped at 100, `total` shows the full count, no amounts). Fields:

- `connectStatus`: `NOT_STARTED` (no Connect account), `INCOMPLETE` (details not submitted), `RESTRICTED` (submitted, payouts disabled by Stripe).
- `remindersSent` and `remindersExhausted`: `true` once all 3 automatic reminders went out; nobody is emailing the athlete any more, so staff should step in.
- `lastStaffNudgeAt` and `lastStaffNudgeBy`: the latest manual nudge.
- `canNudge`: `false` when the athlete is banned or their email is unverified.

`POST /staff/blocked-payouts/:raceEntryId/nudge` emails the athlete the payout-setup reminder now (204). It does not touch the automatic reminder counter and works after the cadence is exhausted. One nudge per entry per 24 h. Errors:

| Code | Meaning | Staff action |
|---|---|---|
| `blocked_payout_not_found` | Entry not blocked any more (athlete became ready or nothing is owed) | Refresh the list; the next payout tick pays. |
| `athlete_banned` | Athlete is banned | Do not email; handle through the ban process. |
| `athlete_email_unverified` | Email never verified | Contact the athlete out of band. |
| `nudge_too_soon` | Nudged within 24 h, or another staff member just did | Wait. |
| `nudge_delivery_failed` | Email provider failed; the nudge was not recorded | Retry; if it fails twice, check the email provider status. |

Each successful nudge logs `payout_staff_action action=nudge race_entry=<id> staff=<id>`. Unverified or banned athletes can only be reached outside the product.
8. Manual resend is not supported: the idempotency key repeats per entry and slot, so a deduping provider would drop it. Contact the athlete directly.

## 3. Existing log lines (not coded by HYR-25)

Kept as-is so existing searches keep working.

| Line (substring) | Level | Meaning and action |
|---|---|---|
| `Auction <id> settlement deferred` | error | Transient settle failure, retried after lease. Cause is in the message. |
| `Auction <id> payout deferred` | error | Transient payout failure, retried after lease. |
| `Auction <id> expiry deferred` | error | Transient expiry or refund failure, retried after lease. |
| `proof reminder deferred` | error | Athlete reminder email failed, retried. |
| `payout blocked` | error | Athlete not eligible (email or Connect). Resolves when they finish. |
| `settlement_earlier_charge_unadoptable` | error | An earlier close charge cannot be reused (other amount, refunded, disputed, unexpected status). Auction stays `PAYMENT_PENDING` and waits until the earlier-charge deadline (72 hours after the charge was created, or the race start if sooner). Staff exit: `fail-payment` or `adopt-charge`. Check Stripe, escalate. |
| `settlement_close_charge_processing` | warn | A close charge is still `processing` at Stripe. Expected to clear in minutes. Page only through `settlement_stuck`. |
| `settlement_earlier_charge_wait_expired` | error | The wait on an earlier close charge ran out and the bid was failed without recording a FAILED escrow row. Check Stripe for money held on the intent in the log (refund or release it), then confirm the runner-up or failed outcome. |
| `payment_reconciliation_duplicate_charge` | error | More than one unrefunded succeeded close charge for a bid. Nothing refunded automatically. Refund the extra manually in Stripe, escalate. |
| `settlement_cas_lost_after_capture` | error | Money collected but another writer settled the auction first. Check the escrow row and Stripe, escalate. Message text after the code is the old `money already collected on <pi> ...` line. |
| `idempotency key was already used with a different card` | error | Retry used a different card than the pinned one. Escalate. |
| `is awaiting payment but has no winning bid` | error | Data inconsistency. Escalate. |
| `is PROOF_APPROVED but has no winning bid or captured escrow` | error | Data inconsistency, payout cannot run. Escalate. |
| `refund not ready` | error | Refund precondition missing during expiry. Check escrow and Stripe. |
| `already has a refunded ledger row` | error | Dispute refund found an existing refund row. Check the ledger and Stripe. |
| `refunded before the uphold tx` | error | Dispute uphold found a prior refund. Check the ledger and Stripe. |
| `stripe_dispute_opened` | error | A cardholder opened a chargeback on a close charge. Line has `dispute`, `auction`, `amount_cents`, `reason`, `evidence_due_by` and `already_paid_out`. Follow the chargeback procedure below before the evidence deadline. |
| `stripe_dispute_closed` | error if `status=lost`, else log | Dispute resolved. `lost` means the funds are gone. If `already_paid_out` was true at open, see the Transfer reversal steps. |
| `stripe_dispute_lost_update` | error | An update event already shows status `lost`. Treat like a lost close. |
| `stripe_dispute_unmatched` | warn | Dispute on a payment intent that is not a close charge in this database (test leftover, other product, or data gap). Check the dashboard; nothing is changed automatically. |
| `payout_blocked_charge_refunded` | error | Payout skipped: the close charge has refunded cents. Auction stays `PROOF_APPROVED`, claim released. Check Stripe, decide by hand. |
| `payout_blocked_charge_disputed` | error | Payout skipped: the charge has an open or lost dispute, or a dispute whose Stripe status the code does not recognize (mapped to `other`, which blocks, fail closed). A won dispute does not block. See the chargeback procedure. |
| `connect_readiness_sweep` | log | Hourly (minute 41) Connect readiness sweep totals: `scanned`, `synced`, `failed`. Runs where `PAYMENT_RECONCILIATION_ENABLED=true`. |
| `connect_readiness_sweep_failed` | error | One athlete's readiness could not be refreshed (`athlete`, `account`, `reason`). Retried next hour. Persistent for one account: check the account in Stripe. |
| `connect_readiness_sweep_error` | error | The whole sweep threw. Check the database and Stripe reachability. |
| `settlement_hold_fallback_charge` | log | Close charge fell back to a fresh saved-card charge instead of capturing the bid hold. `reason` is `no_hold`, `hold_expired` or `hold_unavailable`. A rising `hold_expired` share means holds lapse before close (D4 in the launch checklist). |
| `stripe_event_mode_mismatch` | warn | A webhook with the wrong `livemode` for `STRIPE_MODE` was dropped. Usually a test endpoint pointed at the live app or the reverse. Fix the endpoint. |
| `stripe_event_api_version_mismatch` | warn | Webhook endpoint API version differs from `STRIPE_API_VERSION`. Logged once per version per process. Align the endpoint version. |
| `Auction tick: ...` | log | 16 counters, written only when a counter is non-zero. Silence is not proof of health. |

## 4. External alert rules to create

Once the log platform is chosen, create these. Platform-specific search syntax is not verified: the strings below are plain substrings and the platform is undecided.

1. Any `job_alert` at error level.
2. Any `job_health_probe_failed`.
3. No `job_health` line for 15 minutes.
4. Any line containing `settlement_cas_lost_after_capture`.
5. Any line containing `payment_reconciliation_duplicate_charge`.
6. Any line containing `settlement_earlier_charge_unadoptable`.
7. Any line containing `settlement_close_charge_processing`, to the low-urgency channel.
8. Any line containing `settlement_earlier_charge_wait_expired` at error.
9. Any line containing `stripe_dispute_opened`, to the page channel (evidence deadline is short).
10. Any `stripe_dispute_closed` or `stripe_dispute_lost_update` at error.
11. Any line containing `payout_blocked_charge_refunded` or `payout_blocked_charge_disputed`.
12. Any line containing `connect_readiness_sweep_failed` or `connect_readiness_sweep_error`, low urgency.
13. Any line containing `stripe_event_mode_mismatch` or `stripe_event_api_version_mismatch`, low urgency.
14. `stripe_dispute_unmatched`, low urgency.
15. `settlement_hold_fallback_charge` is informational: chart the rate, no page.

Route `warn` `job_alert` lines (`payment_failed_recent`, `refund_blocked_pending_proof`, `auction_held_payout_gate`) to a lower-urgency channel.

## 5. Chargeback procedure

Disputes are only logged. No code changes auction state or reverses money.

1. On `stripe_dispute_opened`, open the dispute in the Stripe dashboard (Payments > Disputes). Note `evidence_due_by`; missing it loses the dispute. [Stripe's window is usually about 7-21 days, unverified]
2. Submit evidence in the dashboard before the deadline: the proof photo (staff proof review, `proof` for the auction), the bid record (bid amount, time, bidder), and the ToS acceptance record (`tosVersion`, acceptance time) for the bidder. The bid form authorization disclosure counts too once it ships.
3. Decider: the platform owner (the on-call named in launch checklist D2) decides whether to contest or accept. Default is contest when proof was approved.
4. Payout is held automatically: while the dispute is open or lost, the payout step logs `payout_blocked_charge_disputed` and leaves the auction `PROOF_APPROVED`. If the dispute is won, the next payout tick transfers normally.
5. Lost dispute before payout: the auction stays blocked. Refund nothing (Stripe already took the funds). Decide by hand whether the athlete is paid (platform absorbs) and, if so, create the Transfer manually in the dashboard.
6. Lost dispute after payout (`already_paid_out=true`): the platform has paid twice for one charge. Reverse the Transfer in the dashboard (Connect > Transfers > the auction's transfer > Reverse), which pulls funds back from the athlete's connected account if it has balance. Reversal can fail if the athlete already withdrew; then the platform absorbs it. This is manual until the F9 follow-up automates it.
7. Record the outcome on the Linear ticket or incident note. Never edit the auction outcome by hand.

## 6. Refresh token purge (HYR-36)

A daily task (`src/token-purge/`, 03:23 server time) deletes athlete and staff refresh tokens that expired more than 30 days ago, in batches of 1,000 (max 50 batches per table per run). Set `TOKEN_PURGE_ENABLED=false` to disable it on a replica (default `true`).

- `refresh_token_purge athlete_deleted=<n> staff_deleted=<n>` (log): summary, only when something was deleted.
- `refresh_token_purge_failed table=<refresh_tokens|staff_refresh_tokens> <message>` (warn): one table failed, the other still ran.
- `refresh_token_purge_error <message>` (error): the whole run failed unexpectedly.

On failed or error lines, check database connectivity. The purge is idempotent and safe to rerun; the next daily run retries on its own.

## 7. Not covered yet

Reconciliation sweep signals (HYR-73), `PAYMENT_ACTION_REQUIRED` overdue (HYR-70), automatic Transfer reversal (F9), `/health`, metrics.

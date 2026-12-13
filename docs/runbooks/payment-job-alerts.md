# Payment and auction job alerts (HYR-25)

Spec: `docs/specs/2026-12-12-hyr-25-job-monitoring-design.md`. This repo emits signals and documents them. Delivering alerts (pager, Slack, log shipping) is infra and not built.

## 1. How it works

A monitor task (`src/job-health/`) runs every 5 min on each instance with `JOB_MONITOR_ENABLED=true` (default true, independent of `AUCTION_SCHEDULER_ENABLED`). It runs read-only DB probes and logs:

- Per breached signal, `error` or `warn` by the table below:
  `job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1,a2,a3`
  `count` is the full count. `auctions` is at most 5 ids, oldest first. No PII, amounts or card data.
- One heartbeat per successful run, level `log`:
  `job_health alerts=<n> signals=9`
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

Route `warn` `job_alert` lines (`payment_failed_recent`, `refund_blocked_pending_proof`) to a lower-urgency channel.

## 5. Not covered yet

Reconciliation sweep signals (HYR-73), `PAYMENT_ACTION_REQUIRED` overdue (HYR-70), dispute backlog, `/health`, metrics.

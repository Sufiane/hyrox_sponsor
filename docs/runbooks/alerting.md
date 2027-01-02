# Alert routing (HYR-103)

Pushes job-monitor signals and chargebacks to a chat webhook. Signal meaning and detailed steps live in `docs/runbooks/payment-job-alerts.md`; this page covers delivery.

## 1. Configuration

| Env | Default | Meaning |
|---|---|---|
| `ALERT_WEBHOOK_URL` | unset | Slack-compatible incoming webhook. Unset or blank disables delivery (logs only). The URL is a secret and is never logged. |
| `ALERT_MIN_SEVERITY` | `warn` | `warn` sends everything, `error` ignores `warn` signals. |
| `ALERT_COOLDOWN_MINUTES` | `60` | Minimum gap between reminders for a still-active signal. Integer >= 1. |
| `ALERT_WEBHOOK_TIMEOUT_MILLIS` | `5000` | Per-request timeout. Integer >= 100. |

Slack: create an app at api.slack.com/apps, enable Incoming Webhooks, add a webhook to the target channel, copy the URL into `ALERT_WEBHOOK_URL` on the API service (Railway variable). Discord (append `/slack` to its webhook URL) and Mattermost accept the same `{ "text": ... }` body.

## 2. How routing works

- The job monitor (every 5 min) hands the full list of breached signals to the router.
- New signal: one `firing` message (`:rotating_light: [error]` or `:warning: [warn]`).
- Still breached: silent until `ALERT_COOLDOWN_MINUTES` pass, then a `reminder`.
- No longer breached: one `:white_check_mark: [recovered]` message.
- A failed monitor run (`job_health_probe_failed`, usually DB down) fires once, then reminds. The next successful run recovers it. A failed run never recovers other signals.
- `stripe_dispute_opened` is a one-shot: sent every time, no dedupe, no recovery. The text has dispute id, auction id, evidence deadline and whether the payout already happened; no amounts or PII.
- A webhook failure (non-2xx, timeout, network) never breaks the monitor or the Stripe webhook handler. The router logs `alert_send_failed` and leaves state untouched, so a failed `firing`, `reminder` or `recovered` is retried on the next run, and the rest of that run is skipped to avoid stacking timeouts.
- State is in memory. A restart re-sends `firing` for everything still breached. With N instances running the monitor you get N alerts per signal: set `JOB_MONITOR_ENABLED=false` on replicas.

## 3. Signals

| Code | Sev | Meaning | What to do |
|---|---|---|---|
| `auction_close_overdue` | error | Open auction past `closeAt` by 15 min, close job off or failing | payment-job-alerts.md section 2 |
| `settlement_stuck` | error | Winner not charged 1 h after close | payment-job-alerts.md "Settlement" |
| `settlement_attempts_high` | error | Settlement failed 3+ times | payment-job-alerts.md "Settlement" |
| `payment_failed_recent` | warn | Terminal payment failure in last 24 h | Staff review the auction, no automatic retry |
| `payout_stuck` | error | Proof approved, no transfer after 24 h | payment-job-alerts.md "Payout" |
| `payout_attempts_high` | error | Payout failed 3+ times | payment-job-alerts.md "Payout" |
| `expiry_attempts_high` | error | Missed-deadline refund failing 3+ times | Search `expiry deferred`, see section 2 of the alerts runbook |
| `expiry_overdue` | error | Expiry job should have refunded | Search `expiry deferred`, check the scheduler runs |
| `refund_blocked_pending_proof` | warn | Proof review backlog blocks a refund | Clear the proof review queue |
| `auction_held_payout_gate` | warn | Auction held until athlete finishes payout setup | Contact the athlete, see the alerts runbook row |
| `job_health_probe_failed` | error | Monitor could not run its probes (DB unreachable is typical) | Check DB connectivity and API logs; `job_health_probe_failed:` line has the cause |
| `stripe_dispute_opened` | error | Chargeback opened on a close charge | Chargeback procedure, payment-job-alerts.md section 5; act before `evidence_due_by` |

## 4. Fire a test alert

Webhook reachability, from any shell:

```sh
curl -X POST -H 'content-type: application/json' -d '{"text":":warning: [warn] alert test"}' "$ALERT_WEBHOOK_URL"
```

End to end in staging: set `ALERT_WEBHOOK_URL`, then insert a stale open auction (or set `closeAt` of a test auction 20 min in the past with status `OPEN` while `AUCTION_SCHEDULER_ENABLED=false`). Within 5 min `auction_close_overdue` fires; re-enable the scheduler or close the auction and a `recovered` message follows. Stopping the database for one tick fires `job_health_probe_failed`.

## 5. PagerDuty and other targets

Native PagerDuty is out of scope. Point `ALERT_WEBHOOK_URL` at a Slack-compatible bridge (for example a PagerDuty Slack-style integration or any relay that accepts `{ "text": ... }`) if paging is needed.

## 6. Not covered (follow-ups)

- Heartbeat missing (dead man switch): if the API or monitor is down entirely, nothing is sent. Keep the log-platform rule for missing `job_health` for 15 min.
- Shared state across instances (dedupe over restarts and replicas).
- Other `stripe_dispute_*` and unmatched dispute lines are not routed.

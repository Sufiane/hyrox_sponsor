# HYR-25: monitoring and alerting for payment and auction jobs (design)

Ticket: HYR-25. Blocked by HYR-12 (close and settle) and HYR-15 (proof expiry refund), both merged. Related: HYR-14 (payouts), HYR-19 (disputes), HYR-71/HYR-73 (reconciliation), HYR-74 (alert code and runbook for settlements waiting on an earlier charge), HYR-67.

The ticket has no description. Its only content is the HYR-12 hook list (HYR-12 spec section 4.4). The HYR-14 and HYR-15 specs and the README add their own hooks. This spec turns all of them into one mechanism.

Status: draft for user approval. Decisions below are recommendations; open ones are in section 8.

## 1. What exists today

Explored in the repo (nothing assumed):

| Area | State |
|---|---|
| Jobs | One in-process `AuctionSchedulerTask` (`@Interval` 60 s, `running` guard, `AUCTION_SCHEDULER_ENABLED`). It runs materialize, open, close, settle, resolve-payment-actions, payout, expire-proofs through `AuctionService.runLifecycleTick`. Each step is guarded so one failing step does not stop the others. |
| Tick log | `Auction tick: ...` with 16 counters, written **only when a counter is non-zero**. No heartbeat. A dead or disabled scheduler is silent. |
| Deferred lines (error) | `Auction <id> settlement deferred (attempt n): ...`, `payout deferred`, `expiry deferred`, plus `proof reminder deferred`, `payout blocked`. Free text, id embedded, no code. |
| Coded lines | `settlement_earlier_charge_unadoptable` (error), `payment_reconciliation_duplicate_charge` (error). Both are prefixes inside a free-text message. |
| Other error lines | `money already collected on <pi> but the auction was settled by another writer` (error, settle), `idempotency key was already used with a different card` (error), `is awaiting payment but has no winning bid`, `is PROOF_APPROVED but has no winning bid or captured escrow`, `refund not ready`, disputes `already has a refunded ledger row` and `refunded before the uphold tx`. |
| Attempt columns | `settlement_attempts`, `payout_attempts`, `expiry_attempts` on `auctions`. Each resets or is bumped by its claim step. |
| Metrics, health, alerting | **None.** No `/health`, no metrics library, no Sentry, no log shipper config, no deploy manifests in the repo (`ci.yml` only). `main.ts` is a plain Nest bootstrap with Nest's default console logger. |
| Reconciliation sweep (HYR-71/73) | Not in this branch. Only the `payment_reconciliation_duplicate_charge` code exists, inside settle. Its sweep codes are specified in the HYR-71 spec (D8) but not implemented here. |
| Runbooks | `docs/runbooks/stripe-connect-setup.md` only. No operational runbook for stuck settlements or payouts. |

Consequence: there is nowhere to send an alert to. The repo can only (a) emit signals in a form an external tool can match, and (b) document what each signal means. The pager, dashboard or log search that fires on them is infrastructure (HYR-32 territory) and out of scope.

## 2. Problem

Most of the HYR-25 hooks are state conditions, not log events: `PAYMENT_PENDING` for over an hour, `settlement_attempts >= 3`, a count of `PAYMENT_FAILED`. A log-only design cannot see them. Worse, if the scheduler is off or crashed, nothing logs at all, so "no error lines" looks healthy. The mechanism must therefore read the database and must emit something every run.

## 3. Approaches

| | Mechanism | Needs new infra | Covers DB conditions | Covers dead scheduler | Cost |
|---|---|---|---|---|---|
| A | Docs only: catalog existing log lines, tell ops to grep | no | no | no | ~150 lines of docs |
| **B** | **In-process monitor task: periodic read-only probes, one stable-coded log line per breached signal, one heartbeat line per run, plus the runbook catalog** | **no** | **yes** | **yes (missing heartbeat)** | **~700 lines** |
| C | Metrics port + `/metrics` endpoint (Prometheus style) | scraper, dashboards, alert rules | yes | yes | ~900 lines plus infra |
| D | Staff-only `GET /staff/ops/job-health` JSON endpoint | pollers need a staff JWT (15 min access token) | yes | partly | ~500 lines, awkward to poll |

Recommendation: **B**. It is the only option that works with zero infrastructure and still sees state conditions and a dead scheduler. It follows the project's existing convention (HYR-71 D8: stable snake_case code in a log line, alert on the code). If metrics infra arrives later, C can reuse the same probe snapshot: the probes are the reusable part, the log emitter is the thin part.

Rejected: C now (nothing scrapes it, so it ships dead code); D (token lifetime makes unattended polling brittle, and it adds an authenticated surface).

## 4. Design

### 4.1 Module

New `src/job-health/` module, not inside `auctions/`: it spans auction, payment, payout and proof state and must not be a dependency of the jobs it watches.

| File | Role |
|---|---|
| `job-health.signals.ts` | Pure. `SignalCode`, severity table, thresholds, `evaluateSignals(probes, now): Finding[]`. No ORM. |
| `job-health.db.ts` | Only file importing Prisma. `probeAll(now): Promise<Record<SignalCode, Probe>>`. Read-only `count` + `findMany(take 5)` per signal. |
| `job-health.service.ts` | `check(now)`: load probes, evaluate, log findings, log heartbeat. No ORM. |
| `job-health.task.ts` | `@Interval(300_000)`, `running` guard, `JOB_MONITOR_ENABLED`, catch-all that logs `job_health_probe_failed`. |
| `job-health.module.ts` | Registers the four providers; imported by `AppModule`. |

No usecase layer: one flat read-then-log operation, not complex enough (project rule).

### 4.2 Signals

All are read-only queries on `auctions` (plus a join to `sponsorship_proofs`). Thresholds are constants in `job-health.signals.ts`, not env vars (change by PR, one place).

| Code | Severity | Condition | Source hook | Meaning |
|---|---|---|---|---|
| `auction_close_overdue` | error | `status = OPEN` and `closeAt < now - 15 min` | new | Close job is not running or is failing. Covers the dead scheduler for the first step of the chain. |
| `settlement_stuck` | error | `outcome = PAYMENT_PENDING` and `closeAt < now - 1 h` | HYR-12 4.4 | Winner not charged an hour after close. |
| `settlement_attempts_high` | error | `outcome = PAYMENT_PENDING` and `settlementAttempts >= 3` | HYR-12 4.4 | Repeated transient failures or an unadoptable earlier charge. |
| `payment_failed_recent` | warn | `outcome = PAYMENT_FAILED` and `updatedAt >= now - 24 h` | HYR-12 4.4 | Terminal payment failures needing a staff look (silent to bidder until notifications). Count only, no threshold. |
| `payout_stuck` | error | `outcome = PROOF_APPROVED` and `updatedAt < now - 24 h` | README (HYR-14) | Approved proof but no transfer. |
| `payout_attempts_high` | error | `outcome = PROOF_APPROVED` and `payoutAttempts >= 3` | README (HYR-14) | Repeated payout failures. |
| `expiry_attempts_high` | error | `outcome = AWAITING_PROOF` and `expiryAttempts >= 3` | HYR-15 | Refund after a missed deadline keeps failing. |
| `expiry_overdue` | error | `outcome = AWAITING_PROOF`, `proofDeadlineAt < now - 1 h`, and no proof or a `REJECTED` proof | new | The expiry job should have refunded by now. |
| `refund_blocked_pending_proof` | warn | `outcome = AWAITING_PROOF`, `proofDeadlineAt < now`, proof `PENDING` | HYR-15 | Staff review backlog is blocking a bidder refund. |

Not included, with reason:
- `PAYMENT_ACTION_REQUIRED` overdue (HYR-70): the recovery path is not fully wired (memory: HYR-70 unwired). Add when HYR-70 lands.
- Reconciliation sweep "no completed run in 3 h" (HYR-71 follow-up): the sweep is not in this branch. Add with HYR-73.
- Open disputes older than N days (HYR-19): no SLA defined. Own ticket.

### 4.3 Log contract

One line per breached signal, severity by table:

```
job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1,a2,a3
```

- `count` is the full count; `auctions` lists at most 5 ids, oldest first; `oldest_age_min` is minutes since the signal's reference timestamp of the oldest row.
- One heartbeat per run at `log`: `job_health alerts=<n> signals=10`. Absence of this line for 15 minutes (3 runs) is itself the alert for "monitor or whole app is down". Alerting on absence is the external tool's job; the repo guarantees the line is emitted on every successful run.
- A failed probe run logs `job_health_probe_failed: <message>` at error (database unreachable is the main cause).
- Re-alert: a breached signal logs again every run (5 min). That is intentional (alert tools dedupe; the log stays a timeline) and matches the HYR-71 stray-charge convention. Noise is bounded by 10 lines per run.
- No PII: ids only, no email, no card data, no amounts.

### 4.4 Existing log lines

Not renamed. The ticket and three specs reference the literal strings (`Auction <id> settlement deferred`); renaming breaks any search already written from them. They are catalogued as-is in the runbook. The DB probes make the deferred lines redundant for paging (a deferral that persists trips `settlement_attempts_high` or `settlement_stuck`); the lines stay as diagnostic detail.

One small touch-up: the lost compare-and-set after money moved (`settle-auctions.usecase.ts`, the `money already collected ... settled by another writer` error) gets a leading stable code `settlement_cas_lost_after_capture:` so it can be matched like the other coded lines. Message text after the code is unchanged.

### 4.5 Multi-instance

The monitor runs on every instance that has `JOB_MONITOR_ENABLED=true` (default true), independent of `AUCTION_SCHEDULER_ENABLED`: it must keep watching when the scheduler is deliberately off elsewhere. With N instances the same alert appears N times per interval. Accepted for MVP (alert tools dedupe on code; probes are cheap indexed reads). Set the flag false on replicas that should stay quiet.

### 4.6 Query cost

All probes filter on `status`/`outcome`, which are low-cardinality; the existing index is `[status, openAt, closeAt]`. `PAYMENT_PENDING`, `PROOF_APPROVED`, `AWAITING_PROOF` and `PAYMENT_FAILED` rows are few relative to the table, and the monitor runs every 5 min with 10 count + 10 limited findMany queries. No new index now. If the auctions table grows past tens of thousands of rows, add a partial index on `outcome`; recorded as a follow-up, not built.

## 5. Scope

In scope: the monitor module, env flag, log contract, one log-code touch-up, runbook `docs/runbooks/payment-job-alerts.md` (signal catalog, existing log catalog, first-response steps per signal, copy-paste log search patterns), README note.

Out of scope (needs infrastructure or is another ticket):
- Delivering alerts: pager, Slack, email, log shipping, dashboards, uptime checks, alert rules (infra, HYR-32).
- `/health` endpoint and readiness probes (deploy-platform decision, infra).
- Metrics endpoint (approach C).
- Notifying staff in-app.
- Reconciliation sweep signals (HYR-73), HYR-70 recovery signals, dispute SLA.
- HYR-74's alert code for settlements waiting on an earlier charge: `settlement_earlier_charge_unadoptable` already exists; this spec's runbook documents it. If HYR-74 is meant to change that code or add staff tooling, that remains its ticket.

## 6. Testing

- Signals (pure): each signal's severity; evaluate returns nothing for empty probes; finding fields and age math; ordering stable.
- Db (mocked Prisma, vitest-mock-extended): exact `where` shape for each of the 10 signals, thresholds computed from `now`, `take: 5`, ordering oldest first, branded ids.
- Service: logs error vs warn per severity, exact line format, heartbeat on every run including zero findings, no PII.
- Task: respects `JOB_MONITOR_ENABLED`, `running` guard, catches a throwing service and logs `job_health_probe_failed`.
- One integration spec on the throwaway Postgres (existing int config): seed one auction per signal at the boundary (just inside, just outside the threshold) and assert the probe counts. This is the check that the Prisma `where` clauses mean what the table says.
- Existing settle spec updated for the log-code prefix.

## 7. Size and split

Estimated ~720 changed lines excluding docs (code ~330, tests ~390), plus ~170 lines of docs. Backend only, one actor (system, read-only). Over a comfortable single review, near the ~800 cap, so split:

| PR | Content | Est. lines | Depends on |
|---|---|---|---|
| docs | spec, plan, runbook, README note | docs only (~320) | none |
| A: probes | `job-health.signals.ts` + spec, `job-health.db.ts` + spec + int spec | ~430 | none |
| B: runtime | env flag, service + spec, task + spec, module, AppModule wiring, settle log-code touch-up | ~290 | A |

A merged alone changes no runtime behavior. B switches it on. No schema change, no migration, no new dependency, no frontend.

## 8. Open decisions for the user

1. **Mechanism**: approach B (in-process monitor, log lines) recommended. Choose C only if a metrics stack is about to exist; otherwise it ships unused code.
2. **Where do alerts go?** The repo cannot decide this. Which platform runs production logs (Railway logs? Better Stack? Datadog?) determines the exact search strings and the "no heartbeat" rule. Needs a separate infra ticket; the runbook ships generic patterns until then.
3. **`PAYMENT_FAILED` semantics**: the hook says "alert on count". Recommendation: warn when any `PAYMENT_FAILED` auction changed in the last 24 h. Alternative: warn only above a count (for example 3 per day). Which?
4. **Monitor on every instance** with N-fold duplicate alerts (recommended for MVP) versus a DB advisory lock so only one instance reports.
5. **Thresholds** (close overdue 15 min, settlement 1 h, payout 24 h, expiry 1 h, attempts 3): the 1 h and attempts-3 values come from the ticket; 15 min, 24 h (payout, from README) and expiry 1 h are my picks.
6. **HYR-74 overlap**: ask whether HYR-74 expects a new code or only runbook text. If only text, the runbook here closes it; fold or close the ticket.
7. **Existing free-text log lines stay as-is** (recommended) versus a rename to snake_case codes with a search-string migration.

## 9. Risks accepted

- Alerts are only as good as the external routing. Until infra ticket lands, someone must read logs; the runbook lowers that cost but does not remove it.
- Probe `updatedAt` for `payment_failed_recent` and `payout_stuck` is bumped by any later write to the row, so a touched row can leave a signal early or late. Acceptable; no dedicated "entered state at" columns are added for monitoring.
- If the database is down the monitor cannot report on state; `job_health_probe_failed` and the missing heartbeat are the signal.
- Five-minute resolution: a settlement failing for 59 minutes does not trip `settlement_stuck`; `settlement_attempts_high` usually trips first (5-min lease, attempt 3 at about 10 minutes).

## 10. Follow-ups (own tickets)

1. Infra: ship logs and define alert rules from the runbook catalog; `/health`.
2. HYR-73 sweep signals (no completed run in 3 h, stray charge codes).
3. HYR-70 `PAYMENT_ACTION_REQUIRED` overdue signal once wired.
4. Dispute backlog signal once an SLA exists.
5. Metrics endpoint reusing `probeAll`, if a metrics stack appears.
6. Partial index on `auctions.outcome` if the table grows.

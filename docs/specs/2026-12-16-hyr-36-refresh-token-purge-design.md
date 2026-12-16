# HYR-36: purge expired refresh tokens, athlete and staff (design)

Ticket: HYR-36. Related: HYR-3 (athlete refresh tokens), HYR-29 (staff refresh tokens), HYR-25 (job monitoring), HYR-71/73 (sweep pattern), connect readiness sweep.

Status: approved by the user in advance; decisions below are recommendations.

## 1. Problem

`refresh_tokens` and `staff_refresh_tokens` only grow. Every login and every rotation adds a row; nothing deletes them. Rows are only useful until `expires_at`: rotation reuse detection needs revoked rows to stay findable while the token could still be presented, which is until expiry. After expiry the token is rejected as expired whether or not the row exists.

## 2. Rules

- Cutoff is `expires_at < now - 30 days`. Never `revoked_at`. A revoked but unexpired row must survive (reuse detection).
- 30 days grace keeps rows for forensics and absorbs clock skew. The grace is a constant in the service.
- Delete only. No schema change.

## 3. What exists today

- Scheduling: `@nestjs/schedule` with `ScheduleModule.forRoot()` in `AppModule`. Pattern: `*.task.ts` with `@Cron`, `running` guard, `ConfigService` enable flag, catch-all that logs a coded error (`connect-readiness.task.ts`, `payment-reconciliation.task.ts`).
- Monitor (HYR-25): reads auction state only, emits a heartbeat. No generic job registry to plug into.
- Data access: `RefreshTokenDb` (`src/auth/refresh-token.db.ts`), `StaffRefreshTokenDb` (`src/staff-auth/staff-refresh-token.db.ts`). Neither is exported from its module.
- Raw SQL precedent: `$queryRaw` in `place-bid.usecase.db.ts` and `redeem-bidder-recovery.usecase.db.ts`.

## 4. Design

New module `src/token-purge/` (not inside auth or staff-auth: it spans both and must not be a dependency of the login path).

| File | Role |
|---|---|
| `src/auth/refresh-token.db.ts` | add `deleteExpiredBatch(cutoff, limit): Promise<number>` |
| `src/staff-auth/staff-refresh-token.db.ts` | add the same method |
| `src/token-purge/token-purge.service.ts` | cutoff = now - 30 d, batch loop per table, totals, summary log. No ORM import. |
| `src/token-purge/token-purge.task.ts` | `@Cron` daily, `running` guard, `TOKEN_PURGE_ENABLED`, catch-all logging `refresh_token_purge_error` |
| `src/token-purge/token-purge.module.ts` | imports AuthModule and StaffAuthModule (which now export the two dbs), provides service and task; imported by `AppModule` |

No usecase layer: one flat loop, not complex.

Delete query (per table, raw SQL so a bounded batch is possible; Prisma `deleteMany` has no `take`):

```sql
DELETE FROM refresh_tokens
WHERE id IN (SELECT id FROM refresh_tokens WHERE expires_at < $1 ORDER BY expires_at LIMIT $2)
```

Returns affected count. Service loops while count == batch size, capped per run.

Constants in the service: `GRACE_DAYS = 30`, `BATCH_SIZE = 1_000`, `MAX_BATCHES_PER_TABLE = 50` (50_000 rows per table per run; remainder next run, so a large backlog drains over days without long locks).

Logging: `refresh_token_purge athlete_deleted=<n> staff_deleted=<n>` at log level only when either is non-zero (same as readiness sweep). One table failing is caught per table so the other still runs; failure logs `refresh_token_purge_failed table=<name> reason=<msg>` at warn.

## 5. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | `@Cron` task in a new module, same pattern as readiness sweep | Reuses existing infra; no new dependency |
| D2 | Daily at 03:23 (`23 3 * * *`) | Off-peak, off the :17/:41 hourly jobs; hourly is pointless for a 30-day horizon |
| D3 | Own enable flag `TOKEN_PURGE_ENABLED` (default true) | Independent kill switch; not tied to payment flags |
| D4 | No HYR-25 monitor probe, no new `job_alert` code | Monitor probes auction/payment state; a stalled purge is not urgent. Logged error code is enough. Runbook note only |
| D5 | Bounded batches via raw SQL | Avoids one huge delete on first run after months of growth |
| D6 | No index on `expires_at` | Table scans are daily on a small table; migration not worth it. Revisit if the table passes ~1M rows |
| D7 | Service uses the two existing dbs, exported from their modules | Ticket asks for the delete in each `*.db.ts`; a pass-through method on `AuthService` would be bigger than the exports |
| D8 | Use DB-agnostic `new Date()` for now, not DB `now()` | Grace is 30 days; skew is irrelevant |
| D9 | Delete is idempotent; multi-instance runs are safe (second delete just finds nothing) | No lock needed, matches readiness sweep which also has none beyond the in-process guard |

## 6. Testing

- Db unit specs (mocked Prisma): raw call receives cutoff and limit, returns count.
- Db integration specs (throwaway Postgres, skipped when unreachable): rows older than cutoff deleted, within grace kept, revoked-but-unexpired kept, revoked-and-long-expired deleted, limit honored.
- Service spec: cutoff exactly now - 30 d, loop stops on short batch, stops at cap, one table failing does not block the other, no log when zero.
- Task spec: mirrors `connect-readiness.task.spec.ts` (enabled, disabled, error logged, overlap guard).

## 7. Out of scope (follow-ups)

- Purging `email_verification_tokens` and other token tables.
- `expires_at` index.
- HYR-25 probe for purge freshness.

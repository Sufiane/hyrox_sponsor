# HYR-36 refresh token purge: implementation plan

Spec: `docs/specs/2026-12-16-hyr-36-refresh-token-purge-design.md`. Branch hyr-36, three stacked PRs (one commit each). Conventional commits. TDD per slice. Conventions: hexagonal split, branded types, explicit return types, snake_case codes, exact pins (no new deps), nested `describe` per condition, no comments by default.

## Size and split

Total about 420 lines including tests and docs; far under the 800 cap. Split only to keep review small. Backend only, one layer, no actor.

| Slice | Content | Est. lines | Depends on |
|---|---|---|---|
| S1 | athlete `deleteExpiredBatch` in `RefreshTokenDb` + unit + int spec | ~90 | none |
| S2 | staff `deleteExpiredBatch` in `StaffRefreshTokenDb` + unit + int spec | ~90 | none (parallel with S1; stack after S1 on the branch) |
| S3 | purge service, task, module, env flag, db exports, AppModule wiring, runbook note, tests | ~240 | S1, S2 |

## S1: athlete delete query

Commit: `feat(auth): add batched expired refresh token delete`

Files:
- Modify `src/auth/refresh-token.db.ts`
- Modify (or create) `src/auth/refresh-token.db.spec.ts`
- Create `src/auth/refresh-token.db.int.spec.ts` (follow `src/job-health/job-health.db.int.spec.ts`: `createThrowawayDatabase`, `describe.skipIf(!reachable)`)

Tasks:
1. Write failing unit spec: `deleteExpiredBatch(cutoff, limit)` calls `prisma.$executeRaw` once and returns its result.
2. Implement:
   ```ts
   deleteExpiredBatch(cutoff: Date, limit: number): Promise<number> {
     return this.prisma.$executeRaw`DELETE FROM refresh_tokens WHERE id IN (SELECT id FROM refresh_tokens WHERE expires_at < ${cutoff} ORDER BY expires_at LIMIT ${limit})`;
   }
   ```
3. Int spec cases (seed via `createAthlete` fixture, `prisma.refreshToken.create`):
   - when expires_at older than cutoff: deleted
   - when expired but within grace: kept
   - when revoked but unexpired: kept
   - when revoked and expired beyond cutoff: deleted
   - when more rows than limit: deletes exactly limit, returns limit
4. Verify: `npx vitest run src/auth`, int spec against local Postgres (port 5435), lint, typecheck.

## S2: staff delete query

Commit: `feat(staff-auth): add batched expired refresh token delete`

Files:
- Modify `src/staff-auth/staff-refresh-token.db.ts`
- Modify `src/staff-auth/staff-refresh-token.db.spec.ts`
- Create `src/staff-auth/staff-refresh-token.db.int.spec.ts`

Tasks: same as S1 against `staff_refresh_tokens`; seed a `StaffMember` row per test. Same five cases.

## S3: scheduled purge

Commit: `feat(token-purge): purge expired refresh tokens daily`

Files:
- Modify `src/auth/auth.module.ts` (export `RefreshTokenDb`)
- Modify `src/staff-auth/staff-auth.module.ts` (export `StaffRefreshTokenDb`)
- Modify `src/config/env.validation.ts` (`TOKEN_PURGE_ENABLED` boolean default true, beside `JOB_MONITOR_ENABLED`) and its spec if one lists flags
- Create `src/token-purge/token-purge.service.ts` + `.spec.ts`
- Create `src/token-purge/token-purge.task.ts` + `.spec.ts`
- Create `src/token-purge/token-purge.module.ts`
- Modify `src/app.module.ts` (import `TokenPurgeModule`)
- Modify `docs/runbooks/payment-job-alerts.md` or add short section: codes `refresh_token_purge`, `refresh_token_purge_failed`, `refresh_token_purge_error`, flag `TOKEN_PURGE_ENABLED`, what to do (check DB connectivity; safe to rerun)
- Modify `.env.example` / README env table if the flags are listed there (check with grep for `JOB_MONITOR_ENABLED`)

Tasks:
1. Service spec first (fake `RefreshTokenDb`, `StaffRefreshTokenDb` via `mockDeep`), nested describes:
   - when rows are expired: cutoff passed is `now - 30 d` for both dbs
   - when a batch returns fewer than `BATCH_SIZE`: loop stops
   - when batches stay full: stops at `MAX_BATCHES_PER_TABLE`
   - when athlete delete throws: staff still runs, `refresh_token_purge_failed table=refresh_tokens` warned
   - when nothing deleted: no summary log
2. Implement `TokenPurgeService.execute(now: Date): Promise<TokenPurgeTotals>` with constants `GRACE_DAYS = 30`, `BATCH_SIZE = 1_000`, `MAX_BATCHES_PER_TABLE = 50`; private `drain(deleteBatch, cutoff)` helper shared by both tables (no nested function declarations); summary log `refresh_token_purge athlete_deleted=<n> staff_deleted=<n>`.
3. Task spec mirroring `connect-readiness.task.spec.ts`; implement `TokenPurgeTask` with `@Cron('23 3 * * *')`, `running` guard, flag check, catch logging `refresh_token_purge_error <message>`.
4. Module + AppModule wiring; exports on the two auth modules.
5. Runbook and env docs.
6. Verify: full `npx vitest run`, lint, typecheck, `nest build`. Boot check: app starts with flag true and false.

## Deploy notes

- No migration. No new secrets. Default on; set `TOKEN_PURGE_ENABLED=false` to disable.
- First run may delete a large backlog in 50k-row chunks per table per day.

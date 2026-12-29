# HYR-101 `/health` and `/ready` Implementation Plan

Spec: `docs/specs/2026-12-29-hyr-101-health-ready-design.md`

**Goal:** unauthenticated, unthrottled `GET /health` (liveness, no DB) and `GET /ready` (Prisma `SELECT 1` with 2 s timeout, 503 `db_unavailable` on failure).

**Size and split:** about 250 to 300 lines total (source ~90, tests ~160, docs ~20). Fits one PR under the 800-line cap; one actor, one layer (backend). No split. Backend-only: no web work, nothing for `frontend-builder`.

**Conventions to honour:** explicit return types, no barrels, no single-letter names, `readonly` constructor params, blank line before `if`/`return`/`throw`, numeric separators on 5+ digit literals, no comments unless a non-obvious why, nested `describe` per condition with short `it` titles, snake_case error codes, Conventional Commits (`feat(ops): ...`), stage and stop for `/crit` before committing.

Run tests with `npx vitest run <path>`; integration with `npx vitest run --config vitest.integration.config.ts <path>`.

## File map

| Action | Path |
|---|---|
| create | `src/health/health.db.ts`, `health.db.spec.ts`, `health.db.int.spec.ts` |
| create | `src/health/health.service.ts`, `health.service.spec.ts` |
| create | `src/health/health.controller.ts`, `health.http.spec.ts` |
| create | `src/health/health.module.ts` |
| modify | `src/app.module.ts` (import `HealthModule`) |
| modify | `docs/runbooks/pre-deploy-checklist.md` (sections 5, 6, 7) |

## Task 1: db layer

- [ ] Write `health.db.spec.ts` (mock `PrismaService` via `mockDeep`): `ping` calls `$queryRaw` once, resolves `undefined`; when `$queryRaw` rejects, `ping` rejects with the same error (no swallow, no domain throw).
- [ ] Run, confirm fail.
- [ ] Create `health.db.ts`: `@Injectable() class HealthDb { constructor(private readonly prisma: PrismaService) {} async ping(): Promise<void> { await this.prisma.$queryRaw\`SELECT 1\`; } }`. Only file in the module importing the ORM client wrapper.
- [ ] Write `health.db.int.spec.ts` copying the `job-health.db.int.spec.ts` harness (`createThrowawayDatabase`, `isPostgresReachable`, `requireReachableInCi`, `describe.skipIf(!reachable)`); one `it`: `ping` resolves against the real database. Run with the integration config.
- [ ] Stage.

## Task 2: service with timeout

- [ ] Write `health.service.spec.ts` (`mockDeep<HealthDb>`, `vi.useFakeTimers`, `Logger.prototype.warn` spy, as in `token-purge.service.spec.ts`):
  - `describe('when the ping resolves')`: `ready()` resolves; no warn; `vi.getTimerCount()` is 0 afterwards.
  - `describe('when the ping rejects')`: rejects with `ServiceUnavailableException` whose response `message` is `db_unavailable`; warn called with a string containing the cause message; the thrown error text does not contain the cause.
  - `describe('when the ping never settles')`: advance timers 2_000 ms; rejects with the same 503; warn mentions timeout; no leftover timers.
- [ ] Run, confirm fail.
- [ ] Create `health.service.ts`: constant `READINESS_TIMEOUT_MILLIS = 2_000`; `ready(): Promise<void>` races `this.db.ping()` against a timeout promise (timer handle stored, `clearTimeout` in `finally`); catch logs `readiness_db_ping_failed: <message>` via `this.logger.warn` and throws `new ServiceUnavailableException('db_unavailable')`. Extract the timeout promise into a private method (no nested function declarations). No Prisma or `src/prisma` import (depcruise rule).
- [ ] Run, confirm pass. Stage.

## Task 3: controller, module, HTTP-level test

- [ ] Write `health.http.spec.ts` in the style of `src/bids/bid-throttle.spec.ts`: `Test.createTestingModule` with `ThrottlerModule.forRoot([{ ttl: 60_000, limit: 3 }])`, `{ provide: APP_GUARD, useClass: ThrottlerGuard }`, `controllers: [HealthController]`, `HealthService` real with `HealthDb` as `{ ping: vi.fn() }` value; `app.useGlobalFilters(new DomainErrorFilter())` not needed (Nest `HttpException` handled natively) but mirror `main.ts` pipes; `listen(0)`, `fetch`.
  - `describe('GET /health')`: `when called with no credentials` returns 200 `{ status: 'ok' }` and never calls `db.ping`; `when called more times than the throttle limit` all 200.
  - `describe('GET /ready')`: `when the database answers` 200 `{ status: 'ok' }` and header `cache-control: no-store`; `when the database rejects` 503, body strictly equals `{ statusCode: 503, message: 'db_unavailable', error: 'Service Unavailable' }`, and the raw body text does not contain the mocked error message; `when called more times than the throttle limit` all 200 (db ok); `when the ping never settles` (fake timers or a short injected hang plus advance) responds 503.
- [ ] Run, confirm fail.
- [ ] Create `health.controller.ts`: `@Controller() @SkipThrottle()`; `@Get('health') health(): { status: 'ok' }`; `@Get('ready') @Header('Cache-Control', 'no-store') async ready(): Promise<{ status: 'ok' }>` calls `service.ready()`. Explicit return types.
- [ ] Create `health.module.ts` (`controllers: [HealthController]`, `providers: [HealthService, HealthDb]`); add `HealthModule` to `AppModule.imports` (next to `JobHealthModule`).
- [ ] Run the HTTP spec, confirm pass. Stage.

## Task 4: docs

- [ ] `docs/runbooks/pre-deploy-checklist.md` section 6: replace the "Health check: the API has no `/health` endpoint..." bullet with: set Railway healthcheck path to `/ready` on the API service; `/health` is the liveness endpoint for external monitors; explanation that Railway has a single deploy-time healthcheck (gates cutover, not continuous, no restart-on-fail), so `/ready` is the gate and `/health` is for monitors; responses are `ok` or `db_unavailable` only; note these two routes stay public (exempt from the BFF-only `/auth/*` restriction) and unthrottled; mark Railway semantics `[unverified]` until first deploy.
- [ ] Section 5: on the "Confirm `job_health` heartbeat" bullet add a short clarification that this is the log heartbeat, unrelated to `/health`.
- [ ] Section 7: add a bullet for an external uptime monitor on `/health` (page) and `/ready` (alert); delivery is infra, nothing in the repo.
- [ ] Stage.

## Task 5: verify

- [ ] `npm run verify` (format:check, lint, lint:arch, typecheck, tests, workspaces, build) green; run `npm run format` first if prettier complains.
- [ ] `npm run test:integration -- src/health` green when Postgres is up (`docker-compose.yml`).
- [ ] Manual smoke (optional, `qa-verifier`): boot API, `curl -i localhost:$PORT/health` and `/ready`; stop Postgres, confirm `/ready` 503 within ~2 s while `/health` stays 200.
- [ ] Everything staged, not committed. Tell user to run `/crit`. Commit message once approved: `feat(ops): add /health liveness and /ready database readiness endpoints`.

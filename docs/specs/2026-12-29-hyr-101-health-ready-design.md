# HYR-101: `/health` (liveness) and `/ready` (DB ping) endpoints

## Problem

The API has no health endpoint. `docs/runbooks/pre-deploy-checklist.md` section 6 says "use a TCP check on `PORT` on Railway, or add an endpoint as a follow-up". A TCP check says the socket is open, not that Prisma can reach Postgres. This ticket is the follow-up.

## Scope

Backend only, one actor (unauthenticated infra caller), one layer. Estimated 250 to 300 lines including tests and docs, so a single PR, no split.

Out of scope (separate tickets if wanted): `railway.json` config-as-code, readiness flipping to 503 on SIGTERM drain, Stripe/storage dependency checks, metrics endpoint.

## Findings from the repo

- `src/main.ts`: no global prefix, `helmet()` on, `enableCors` allowlist, `rawBody: true`, global `ValidationPipe`, `TRUST_PROXY_HOPS`. None blocks a plain `GET /health`. CORS only acts when an `Origin` header is sent; Railway's probe sends none. Helmet only adds response headers. No host allowlist, so Railway's probe `Host: healthcheck.railway.app` is accepted.
- `src/app.module.ts`: `ThrottlerGuard` is `APP_GUARD` (60 req/min per IP). There is no global auth guard; auth is per-route. So "unauthenticated" is the default; only the throttle must be opted out.
- Throttle opt-out precedent: `@SkipThrottle()` at class level on `src/stripe/webhooks/stripe-webhook.controller.ts`.
- Module layout precedent: `src/job-health/` (`*.module.ts`, `*.service.ts`, `*.db.ts`, `*.db.spec.ts`, `*.db.int.spec.ts`). `PrismaModule` is `@Global`, so a db class injects `PrismaService` without importing the module.
- Error convention: snake_case code in the response `message`, readable detail in a `Logger` line at the throw site (`DomainErrorFilter` shape: `{ statusCode, message, error }`).
- HTTP-level test precedent: `src/bids/bid-throttle.spec.ts` builds `Test.createTestingModule` with the real `ThrottlerGuard`, `createNestApplication`, `listen(0)`, and uses `fetch`. No supertest in the repo. Integration tests (`*.int.spec.ts`, own vitest config, throwaway Postgres) exist for db classes only.
- `.dependency-cruiser.cjs` forbids `*.service.ts` from importing `@prisma/client` or anything under `src/prisma/`.

## Design

New module `src/health/` (name distinct from existing `JobHealthModule`, which is the payment-job monitor).

| File | Role |
|---|---|
| `health.controller.ts` | `@Controller()` + `@SkipThrottle()`. `GET /health`, `GET /ready`. |
| `health.service.ts` | `ready()`: races `db.ping()` against a timeout, logs and throws on failure. No ORM import. |
| `health.db.ts` | `ping(): Promise<void>` doing `` this.prisma.$queryRaw`SELECT 1` ``. Only ORM file. No throws. |
| `health.module.ts` | controllers `[HealthController]`, providers `[HealthService, HealthDb]`. Imported in `AppModule`. |

### Endpoints

| Route | Meaning | DB | Success | Failure |
|---|---|---|---|---|
| `GET /health` | Process is up and the event loop answers | none | `200 {"status":"ok"}` | n/a |
| `GET /ready` | Process can serve traffic: DB reachable | `SELECT 1` | `200 {"status":"ok"}` | `503 {"statusCode":503,"message":"db_unavailable","error":"Service Unavailable"}` |

- `/health` is handled in the controller (no service, no db): nothing to orchestrate, matches "module with no DB access has no db file" for that route. It must never touch Prisma, so a DB outage cannot restart-loop the API.
- `/ready` sets `Cache-Control: no-store` so no intermediary caches a green result.
- Response bodies contain no version, uptime, env, host, DB name or error text. The 503 body is the snake_case code only; the underlying error message (Prisma may include host or port) goes to the log only.

### Timeout

`READINESS_TIMEOUT_MILLIS = 2_000`, a module constant, not env config (YAGNI; one fewer boot-validated variable). Implemented in the service with `Promise.race` against a `setTimeout` rejection, timer cleared in `finally` so a healthy ping leaves no handle. Timeout and ping rejection are treated identically: warn-log, throw `ServiceUnavailableException('db_unavailable')`.

Known limit: Prisma does not cancel the in-flight query when the race loses; it finishes or fails on its own. A `SELECT 1` is cheap, but if the pool is exhausted the race still returns 503 within 2 s, which is the point. A probe cannot pile up unbounded because callers (Railway, uptime monitors) poll serially at intervals well above 2 s.

### Logging

`private readonly logger = new Logger(HealthService.name)`; on failure `logger.warn('readiness_db_ping_failed: <error message or timeout>')`. `warn`, not `error`, to avoid tripping the "any `job_alert` error" style alert rules in `payment-job-alerts.md` (those key on `job_alert`, so this is a safety margin, not a dependency). No log on success (probes would flood logs).

### Throttle

`@SkipThrottle()` at class level, same as the Stripe webhook controller. Probes from the platform share an IP and would otherwise 429 after 60 per minute.

### Branded types

None applicable: no ids, money, emails or external-API values cross the boundary. The db method returns `void`; the raw `[{ '?column?': 1 }]` result is discarded inside `HealthDb` so nothing unbranded reaches the service.

### Railway documentation (pre-deploy checklist)

Edit `docs/runbooks/pre-deploy-checklist.md` section 6, replacing the "Health check" bullet:

- API service healthcheck path: `/ready` (Railway Settings, Deploy, Healthcheck Path).
- `/health` is the pure liveness endpoint, for external uptime monitors and manual checks. Railway has no separate liveness vs readiness probe: its single healthcheck runs at deploy time and gates the cutover from the old to the new deployment; it is not continuous monitoring and it does not restart a running service (restarts follow the restart policy on process exit). So `/ready` is the right deploy gate (do not cut over to a build that cannot reach Postgres), and `/health` exists so that an external monitor can distinguish "process down" from "DB down" [unverified: confirm Railway healthcheck semantics in the dashboard at first deploy].
- Health endpoints are intentionally outside the BFF-only restriction on `/auth/*`: the platform probe and monitors must reach them. They expose nothing but `ok` or `db_unavailable`.
- Healthcheck timeout: Railway default is fine; endpoint answers in well under 2 s.
- Add an evidence line to section 7 (Monitoring): external uptime monitor on `/health` (page) and `/ready` (alert) is operational, not in repo.

(The ticket mentions a "Health section/evidence reference"; the checklist currently has no section by that name, only the one bullet in section 6 and the heartbeat bullet in section 5. The edit goes in section 6, with a one-line cross-reference from the section 5 heartbeat bullet to avoid confusing `job_health` heartbeat with `/health`.)

## Testing

1. `health.service.spec.ts` (unit, `mockDeep<HealthDb>`, fake timers): when ping resolves returns; when ping rejects throws 503 `db_unavailable` and warns with the cause; when ping never resolves, after 2 s throws 503 and warns timeout; success leaves no pending timer.
2. `health.controller.spec.ts` / `health.http.spec.ts` (HTTP-level, `bid-throttle.spec.ts` style, real `ThrottlerGuard` with a small limit, `fetch`): `/health` 200 `{status:'ok'}` without credentials and does not call the db; `/ready` 200 with db mocked ok, 503 body exactly `{statusCode:503,message:'db_unavailable',error:'Service Unavailable'}` with db mocked failing and the body contains no error text; both routes stay 200 after more requests than the throttle limit from one IP; `/ready` carries `Cache-Control: no-store`.
3. `health.db.spec.ts` (unit, mocked `PrismaService`): `ping` issues one `$queryRaw` and resolves void. `health.db.int.spec.ts` (throwaway Postgres, `describe.skipIf(!reachable)` as in job-health): `ping` resolves against a real database.

`npm run verify` (format, lint, `lint:arch`, typecheck, tests, build) must pass.

## Open questions

1. Should `/ready` also flip to 503 once shutdown starts (SIGTERM drain)? Default here: no; `enableShutdownHooks` and Railway overlap deploys already cover it. Separate ticket if wanted.
2. Should the Railway healthcheck path be committed as `railway.json` instead of dashboard-only? Default: dashboard, documented in the checklist.
3. Is gating deploy on DB reachability acceptable (a Postgres outage during a deploy then blocks the cutover)? Default: yes, deliberate; Prisma `$connect` in `onModuleInit` already fails boot when the DB is down.

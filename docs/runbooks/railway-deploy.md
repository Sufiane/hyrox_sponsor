# Continuous deployment to Railway (HYR-104)

Flow: push to `main` -> `ci` passes -> `deploy` workflow -> **staging** (auto) -> **production** (waits for a GitHub environment approval). Each environment deploys the API first, then the web app (pre-deploy checklist section 1). Nothing here was run against a real Railway account; first-deploy items are [unverified].

## How it works

| Piece | File | Behaviour |
|---|---|---|
| Trigger | `.github/workflows/deploy.yml` | `workflow_run` on `ci`, only for `main` pushes with conclusion `success`. Serialised (`concurrency: deploy`, no cancel) |
| Deploy job | `.github/workflows/deploy-railway.yml` | `railway up --ci --service api`, poll `API_URL/ready`, `railway up --ci --service web`, poll `WEB_URL/health` |
| API config | `railway.api.json` | Build `prisma generate` + `npm run build`; **pre-deploy `prisma migrate deploy`**; healthcheck `/ready` |
| Web config | `railway.web.json` | Build `npm run -w web build`; start `node build`; healthcheck `/health` (route in `web/src/routes/health`) |

Migrations run as Railway's pre-deploy command inside the project's private network, so the database URL never leaves Railway. A failing migration fails the deployment and the previous deployment keeps serving. Railway's healthcheck gates cutover: `/ready` (DB reachable) for the API, `/health` for web.

## One-time setup (not automatable from this repo)

Railway:
1. Create a project with two environments: `staging` and `production`.
2. In each environment create services `api` and `web` (empty services, deploy via CLI, no repo connection needed) and a Postgres service. Names `api` and `web` are what the workflow passes to `--service`.
3. Service settings: leave Root Directory empty; set **Config as Code path** to `/railway.api.json` (api) and `/railway.web.json` (web).
4. Set variables per environment (tables below). Staging uses Stripe **test** keys and its own Postgres, bucket and webhook secrets; production uses live keys (stripe-launch-checklist section C).
5. Generate a public domain for `api` and `web` in each environment (the workflow polls them).
6. Create one **project token** per environment (Project Settings, Tokens).

GitHub (repo Settings, Environments):
1. Create environments `staging` and `production`.
2. `production`: enable **Required reviewers** (this is the manual approval gate); optionally restrict to branch `main`.
3. Per environment add secret `RAILWAY_TOKEN` (that environment's project token) and variables `API_URL` (e.g. `https://api-staging.example.com`, no trailing slash) and `WEB_URL`.
4. Branch protection on `main`: require the `verify` and `integration` checks (already recommended in README).

## Variables

API service (runtime): see pre-deploy checklist section 2 for meaning and values. Per environment differences:

| Variable | Staging | Production |
|---|---|---|
| `DATABASE_URL` | Reference the staging Postgres (`${{Postgres.DATABASE_URL}}`) | Production Postgres reference |
| `NODE_ENV` | `production` | `production` |
| `STRIPE_MODE`, `STRIPE_SECRET_KEY`, `STRIPE_PLATFORM_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET` | `test` + `sk_test_...`, own webhook endpoints | `live` + `sk_live_...` |
| `CORS_ORIGINS`, `WEB_BASE_URL`, `STRIPE_CONNECT_RETURN_URL`, `STRIPE_CONNECT_REFRESH_URL` | Staging web origin | Production web origin |
| `JWT_SECRET`, `STAFF_JWT_SECRET`, `BIDDER_JWT_SECRET` | Distinct random 32+ chars, never shared with production | Same rule |
| `STORAGE_*` | Staging bucket | Production bucket |
| `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_RESEND_API_KEY` | `resend` or `log` | `resend` |
| `TRUST_PROXY_HOPS`, `RESULT_PROOF_URL_HOSTS`, job flags | As checklist sections 2, 5 | As checklist sections 2, 5 |

Do not set `PORT` (Railway injects it).

Web service:

| Variable | When | Value |
|---|---|---|
| `VITE_API_BASE_URL` | build | API public URL for that environment |
| `VITE_STRIPE_PUBLISHABLE_KEY` | build | `pk_test_...` (staging) / `pk_live_...` (production) |
| `ORIGIN` | runtime | Public `https://` web origin |
| `ADDRESS_HEADER`, `XFF_DEPTH` | runtime | `X-Forwarded-For`, number of proxies in front of web |

GitHub-side names: secret `RAILWAY_TOKEN`; variables `API_URL`, `WEB_URL` (both per environment).

## Rollback

- **App code, no migration involved**: Railway dashboard, service, Deployments, pick the last good deployment, Redeploy (or `railway redeploy --service <name>` with an environment token). This reuses the old build and does not re-run the pre-deploy command. Do web and API separately; API first if the bad release was both.
- **Release with a migration**: `prisma migrate deploy` is forward-only. Redeploying the old API image does not undo the schema. Before shipping a migration, make it backward compatible with the previous release (add nullable column or table first, drop or tighten in a later release) so a code rollback is safe. If the schema itself must be undone, write a new forward migration that reverses it and ship it through the normal pipeline; as a last resort restore the Postgres backup (pre-deploy checklist section 4) and accept the data loss since the backup.
- **Stop further deploys**: disable the `deploy` workflow in GitHub Actions, or reject the pending `production` approval.
- A redeploy of an old build while `main` has newer commits is overwritten by the next merge; revert the bad commit on `main` to make the rollback stick.
- Verify after any rollback: `/ready` on the API, `/health` on web, and the `job_health` log heartbeat within 5 minutes.

## Not verified

- `railway up --ci` exit semantics: it may return after the build, before the Railway healthcheck cutover. The readiness poll after it is a best-effort guard and cannot distinguish old from new deployment, so a failed new deployment can still show a green workflow while the old one serves.
- Railpack honouring `preDeployCommand` with `prisma` (a devDependency) present at runtime; confirm at first staging deploy.
- Project-token scope with `--service` when the service has no repo link.

# Sentry error tracking (HYR-102)

API (`@sentry/node`) and web (`@sentry/sveltekit`, server and browser) report unhandled exceptions and 5xx responses. Everything is a no-op until a DSN is set: with `SENTRY_DSN` (API, web server) or `VITE_SENTRY_DSN` (browser) unset, `Sentry.init` is never called and nothing leaves the process. Nothing here was run against a real Sentry project; first-event verification is [unverified].

## What is reported

| Reported | Not reported |
|---|---|
| Unhandled exceptions (API request path, background jobs, `uncaughtException`, `unhandledRejection`) | 4xx responses: validation, auth, throttling, and every domain error mapped below 500 (`NotFoundError`, `ConflictError`, ...) |
| 5xx responses, including domain errors mapped to 5xx (Stripe `502`s, unmapped `DomainError`) | SvelteKit `error(4xx)` (404 pages etc.) |
| Unexpected web server and browser errors (`handleError`) | Performance traces (`tracesSampleRate` is 0) |

## Scrubbing

Applied in `beforeSend` on both sides before anything is sent; `sendDefaultPii` is off.

- Request headers `authorization`, `cookie`, `set-cookie`, `x-api-key`; request cookies and body are dropped. On the API only, the `stripe-signature` header is also dropped (web never receives it).
- The `user` object is dropped.
- Email addresses, JWTs/bearer tokens and Stripe ids (`pi_`, `cus_`, `acct_`, `whsec_`, `sk_`, ...) are replaced with `[email]`, `[token]`, `[stripe_id]` in messages, exception values, breadcrumbs, extras and contexts.
- Any key named like `token|secret|password|authorization|cookie|email` is fully redacted.
- Web URLs carry tokens (`reset-password`, `verify-email`): token-like query values are redacted in request, breadcrumb and transaction URLs.
- API: `token|code|reset|key` query values are redacted in every scrubbed string (breadcrumbs, exception messages), not only request URLs.

## Environment variables

| Variable | Service | When | Required | Meaning |
|---|---|---|---|---|
| `SENTRY_DSN` | api, web | runtime | no | Project DSN. Unset or blank disables Sentry |
| `SENTRY_ENVIRONMENT` | api, web | runtime | no | Tag `environment`. Defaults to `NODE_ENV` (api) / build mode (web) |
| `SENTRY_RELEASE` | api, web | runtime | no | Tag `release`. Defaults to `RAILWAY_GIT_COMMIT_SHA` |
| `VITE_SENTRY_DSN` | web | **build** | no | Browser DSN (inlined at build). Unset disables browser reporting |
| `VITE_SENTRY_ENVIRONMENT` | web | **build** | no | Browser `environment` tag |
| `VITE_SENTRY_RELEASE` | web | **build** | no | Browser `release` tag. Set to the same commit SHA as the server |

The API reads `SENTRY_*` from the real process environment (Railway variables) because Sentry is initialised before Nest's `ConfigModule` loads `.env`. Values in a local `.env` file are not seen; export them in the shell instead. Blank values are treated as unset.

Railway injects `RAILWAY_GIT_COMMIT_SHA` only for repo-connected deploys; this repo deploys via `railway up` (see `railway-deploy.md`), so set `SENTRY_RELEASE` / `VITE_SENTRY_RELEASE` explicitly (e.g. `${{RAILWAY_DEPLOYMENT_ID}}` or the git SHA from the deploy workflow) or release tags will be empty. [unverified]

## Setup

1. Create two Sentry projects (`hyrox-api`, `hyrox-web`), or one per environment if you prefer separate quotas.
2. Set the variables above per Railway environment (staging and production use different `SENTRY_ENVIRONMENT` values, and ideally different DSNs).
3. `VITE_*` values are build-time: redeploy `web` after changing them.
4. Trigger a test error in staging and confirm it arrives scrubbed (no emails, tokens, Stripe ids, auth headers).

## Not done (follow-ups)

- Source map upload in CI (needs `SENTRY_AUTH_TOKEN`, org and project): without it browser stack traces are minified.
- Product analytics and consent copy (separate from error tracking).
- Alert rules and ownership in the Sentry UI.

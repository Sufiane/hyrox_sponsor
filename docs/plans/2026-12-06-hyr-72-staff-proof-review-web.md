# HYR-72 Staff Proof Review Web Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff sign in on the web, review the oldest pending sponsorship proofs first (50 cap, pendingTotal shown), view media via signed URL, approve or reject with a reason, and see the stale-review conflict when the proof moved under them.

**Architecture:** Frontend only. Parallel staff session (BFF cookie + in-memory bearer) mirroring the athlete session in web/src/lib/auth and web/src/lib/server; staff proof API client mirroring web/src/lib/proofs. Three SvelteKit routes under web/src/routes/staff/. No backend changes.

**Tech Stack:** SvelteKit 3, Svelte 5, Tailwind 4, Vitest 5 + @testing-library/svelte (jsdom, globals). No new npm dependencies.

**Spec:** docs/specs/2026-12-06-hyr-72-staff-proof-review-web-design.md (decisions W1-W11).

**Base:** main. HYR-28 controller and HYR-29 staff auth already exist (verified in spec sections 1-3); do not add backend routes.

## Proposed ticket split (read first)

Total about 2,100 lines (tests included, docs excluded), single layer (web), single actor (staff). Split into three stacked, independently mergeable PRs. Each slice ends with svelte-check + vitest for its files; stage and stop before committing (user runs /crit).

| Slice | Branch | Layer / actor | Depends on | Est. lines | Tasks |
|---|---|---|---|---|---|
| S0 docs | hyr-72 | docs | none | spec + plan | none |
| A staff auth web | hyr-72-a | web, staff | S0 | 750 | 1-3 |
| B staff proof API + queue | hyr-72-b | web, staff | A | 600 | 4-6 |
| C detail viewer + actions | hyr-72-c | web, staff | B | 650 | 7-8 |

Parallelism: A must land first (session + gate are the seam). B can be built against a stubbed staff session once A merges. C needs B items. Branch names zero-padded (`hyr-72`). Conventional commits.

Follow-ups to file as their own tickets (not footnotes): bib/result review UI (reuses the staff session; generalize session.svelte.ts then), queue cursor pagination beyond 50, review history, athlete notifications.

## File map

| File | Action | Task |
|---|---|---|
| web/src/lib/server/backend-staff-auth.ts, -staff-auth.spec.ts | new | 1 |
| web/src/lib/server/staff-session-handlers.ts, .spec.ts | new | 1 |
| web/src/lib/server/staff-session-handlers.app.ts | new | 1 |
| web/src/routes/staff/session/login, refresh, logout/+server.ts | new | 1 |
| web/src/lib/staff/staff-auth-types.ts, staff-auth-api.ts, .spec.ts | new | 2 |
| web/src/lib/staff/staff-session.svelte.ts, .spec.ts | new | 2 |
| web/src/lib/staff/staff-auth-errors.ts, .spec.ts | new | 2 |
| web/src/lib/staff/StaffAuthGate.svelte, .spec.ts | new | 2 |
| web/src/lib/staff/StaffLoginForm.svelte, .spec.ts | new | 3 |
| web/src/routes/staff/+layout.svelte, login/+page.svelte | new | 3 |
| web/src/lib/staff/staff-proof-types.ts | new | 4 |
| web/src/lib/staff/staff-proof-api.ts, .spec.ts | new | 4 |
| web/src/lib/staff/staff-proof-errors.ts, .spec.ts | new | 4 |
| web/src/lib/staff/authed-staff-proof-api.ts | new | 4 |
| web/src/lib/staff/StaffProofQueue.svelte, .spec.ts | new | 5 |
| web/src/routes/staff/proofs/+page.svelte | new | 6 |
| web/src/lib/staff/StaffMediaViewer.svelte, .spec.ts | new | 7 |
| web/src/lib/staff/StaffReviewActions.svelte, .spec.ts | new | 8 |

New *.spec.ts files sit next to their subject. Vitest web specs: describe('when ...') per condition, short it titles. Direct browser-to-API proof calls and BFF auth calls follow the athlete patterns in web/src/lib/proofs/authed-proof-api.ts and web/src/lib/server/session-handlers.ts; copy their shapes exactly.

## Task 1 (A): staff BFF

**Files:** web/src/lib/server/backend-staff-auth.ts (+spec), staff-session-handlers.ts (+spec), staff-session-handlers.app.ts, web/src/routes/staff/session/{login,refresh,logout}/+server.ts.

- [ ] `backend-staff-auth.ts`: `createBackendStaffAuth({ baseUrl, fetchImpl }): BackendStaffAuth` with `login(email, password, clientIp)` POST /staff/auth/login (200), `refresh(refreshToken, clientIp)` POST /staff/auth/refresh (200), `logout(refreshToken, clientIp)` POST /staff/auth/logout (204). Same `post` helper, `BackendAuthResult<T>`, `errorCode()` import, and `request_failed` fallback as backend-auth.ts. `X-Forwarded-For` header only when clientIp != null.
- [ ] `staff-session-handlers.ts`: `createStaffSessionHandlers({ backend, secure, maxAgeSeconds }): StaffSessionHandlers` with `login(request, jar, clientIp)`, `refresh(jar, clientIp)`, `logout(jar, clientIp)`. Login validates {email, password} strings else 400 validation_failed; on success writes cookie hyrox_staff_refresh (path /staff/session, httpOnly, sameSite strict, maxAge 2_592_000) and returns { accessToken, expiresIn, staff } without the refresh token. Refresh with no cookie returns 401 invalid_refresh_token; on 401 from backend clears the cookie. Logout always clears and returns 204. Reuse `readRefreshToken`/`writeRefreshToken`/`clearRefreshToken` with a staff cookie name/path, or parameterize refresh-cookie.ts with the name+path; do not change the athlete cookie name.
- [ ] `staff-session-handlers.app.ts`: wire `createBackendStaffAuth({ baseUrl: VITE_API_BASE_URL ?? http://localhost:3000, fetchImpl: fetch })` and `secure: !dev, maxAgeSeconds: 2_592_000`, mirroring session-handlers.app.ts.
- [ ] Route handlers: each +server.ts exports `POST` delegating to the matching handler with (request|cookies, resolveClientIp(getClientAddress)). Copy session/login/+server.ts.
- [ ] Specs: backend posts to /staff/auth/* with X-Forwarded-For, maps non-ok to { status, code }, network throw to 502 request_failed, logout ignores result. Handlers set cookie on login, clear on 401 refresh and on logout, return 400 validation_failed on bad body.

## Task 2 (A): staff session client + gate

**Files:** web/src/lib/staff/staff-auth-types.ts, staff-auth-api.ts (+spec), staff-session.svelte.ts (+spec), staff-auth-errors.ts (+spec), StaffAuthGate.svelte (+spec).

- [ ] `staff-auth-types.ts`: `SessionStaff { id, name, email }`, `StaffAccessGrant { accessToken, expiresIn }`, `StaffAuthGrant extends StaffAccessGrant { staff: SessionStaff }`, `StaffApiError(status, code)`, `StaffNotAuthenticatedError`. Mirror auth-types.ts names.
- [ ] `staff-auth-api.ts`: `createStaffAuthApi({ fetchImpl }): StaffAuthApi` posting same-origin to /staff/session/login, /staff/session/refresh, /staff/session/logout. Mirror auth-api.ts `send` (credentials same-origin, 204 -> undefined, non-ok -> StaffApiError). Refresh takes no body (cookie). Logout never throws.
- [ ] `staff-session.svelte.ts`: `createStaffSession({ authApi, now, locks, fetchMe })` mirroring session.svelte.ts. `fetchMe` GETs `${VITE_API_BASE_URL}/staff/auth/me` with the bearer and maps { id, name, email }, else null. Lock `hyrox-staff-session-refresh`. Status/athlete equivalents: `status`, `staff`. Singleton `staffSession`. `isExpiringSoon` margin 30s.
- [ ] `staff-auth-errors.ts`: `staffAuthErrorMessage(code, status)`: invalid_credentials -> incorrect-credentials copy; invalid_token/invalid_refresh_token -> sign-in-again copy; 429 special case; fallback generic. Mirror auth-errors.ts.
- [ ] `StaffAuthGate.svelte`: props { session: StaffSession-ish, goto, children, loginPath = '/staff/login' }. Redirects only when session.status === 'anonymous', once, to `${loginPath}?next=${encodeURIComponent(location.pathname + location.search)}`. Renders children when authenticated, "Checking session..." while loading. Mirror AuthGate.svelte exactly.
- [ ] Specs: session bootstrap/login/refresh-fail/logout; api paths; errors map incl. 429; gate redirect-once behavior with fake session (createFakeStaffSession in staff-session test helper mirroring test-session.ts).

## Task 3 (A): staff login page + layout

**Files:** web/src/lib/staff/StaffLoginForm.svelte (+spec), web/src/routes/staff/+layout.svelte, web/src/routes/staff/login/+page.svelte.

- [ ] `StaffLoginForm.svelte`: props { session, onsuccess? }. Reuses validateLogin, safeNext is used by the page not the form. Field errors via FieldErrors; submit trims email, calls session.login, maps StaffApiError via staffAuthErrorMessage; 401 invalid_credentials shows role=alert. Style classes from auth-classes.ts. Submit button pending state "Signing in...". Mirror LoginForm.svelte minus resend-verification branches.
- [ ] `web/src/routes/staff/+layout.svelte`: `onMount(() => { void staffSession.bootstrap(); })` rendering children. Mirror routes/+layout.svelte but for the staff session only.
- [ ] `web/src/routes/staff/login/+page.svelte`: reads `next` via safeNext(page.url.searchParams.get('next')), $effect navigates to next when staffSession.status === 'authenticated', renders StaffLoginForm. Mirror routes/login/+page.svelte; no signup link.
- [ ] Spec (StaffLoginForm.spec.ts): accepted login calls session.login with trimmed email and onsuccess; rejected login shows incorrect message and no navigation; blank fields show field errors and block submit.
- [ ] `cd web && npm run check && npx vitest run src/lib/staff src/lib/server`. Stage.

## Task 4 (B): staff proof API client

**Files:** web/src/lib/staff/staff-proof-types.ts, staff-proof-api.ts (+spec), staff-proof-errors.ts (+spec), authed-staff-proof-api.ts.

Types (copy the wire shapes; dates stay ISO strings on the client):

```ts
export interface StaffProofItem {
  auctionId: string;
  athleteId: string;
  athleteName: string;
  raceName: string;
  raceDate: string;
  zone: BodyZone;
  bibNumber: string | null;
  mediaKey: string;
  mediaKind: 'PHOTO' | 'VIDEO';
  contentType: string;
  sizeBytes: number;
  submittedAt: string;
  proofDeadlineAt: string;
}
export interface AwaitingReviewResult { items: StaffProofItem[]; pendingTotal: number }
export interface ProofMediaAccess {
  url: string;
  expiresAt: string;
  mediaKey: string;
  mediaKind: 'PHOTO' | 'VIDEO';
  contentType: string;
}
```

- [ ] `staff-proof-api.ts`: `createStaffProofApi(baseUrl, authedFetch): StaffProofApi` with `listAwaitingReview()` GET `${baseUrl}/staff/proofs/awaiting-review`, `getMediaUrl(auctionId)` GET `${baseUrl}/staff/proofs/${encodeURIComponent(auctionId)}/media-url`, `approve(auctionId, reviewedMediaKey)` POST `.../approve` body { reviewedMediaKey }, `reject(auctionId, reviewedMediaKey, reason)` POST `.../reject` body { reviewedMediaKey, reason }. Use `sendJson` from lib/results/api-result for GETs and a no-content helper for 204s (assert ok status 204, return value undefined; non-ok maps via errorCode). Mirror proof-api.ts.
- [ ] `staff-proof-errors.ts`: `staffProofErrorMessage(code, status)` mapping proof_not_found, proof_not_pending, proof_not_awaiting, proof_media_changed, proof_review_conflict, validation_failed, rejection_reason_required, 401 not_authenticated, request_failed; 429 special case. Messages per spec section 7.
- [ ] `authed-staff-proof-api.ts`: `authedStaffProofApi()` returns createStaffProofApi with createAuthedFetch({ session: staffSession }). Mirror authed-proof-api.ts.
- [ ] Specs: each route URL/body/status (204 -> ok undefined; GET JSON ok); auctionId with slashes encoded; error propagation with message code; errors module covers every code + 429 + fallback.

## Task 5 (B): queue list component

**Files:** web/src/lib/staff/StaffProofQueue.svelte (+spec).

- [ ] Props: { items: StaffProofItem[], pendingTotal: number, selectedAuctionId: string | null, onSelect: (auctionId: string) => void }. Presentational only; no fetching.
- [ ] Row shows: zone label via BODY_ZONE_LABELS, athleteName, raceName + formatRaceDate(raceDate, 'UTC'), bibNumber ?? 'no bib', mediaKind, size as MB (sizeBytes / 1_048_576, one decimal), waiting time computed from submittedAt vs now prop (minutes/hours/days, e.g. "waiting 3h"), proofDeadlineAt formatted date. Selected row highlighted. Rows are buttons for keyboard/select semantics.
- [ ] Empty state when items.length === 0: "No proofs awaiting review." Header line shows "Showing N of M" only when pendingTotal > items.length; otherwise nothing extra.
- [ ] Spec: renders items in given order with all fields; capped header shows counts; empty state; selected row marked; clicking a row calls onSelect with its auctionId.

## Task 6 (B): queue page

**Files:** web/src/routes/staff/proofs/+page.svelte.

- [ ] Wraps content in StaffAuthGate with the staff session and goto. Owns state: items, pendingTotal, selected item (object, not just id), loadError, loadStatus ("Loading staff proof queue...").
- [ ] $effect when session authenticated calls loadQueue(): api.listAwaitingReview(); ok -> set items/pendingTotal, reselect by stored id if still present else clear; !ok -> staffProofErrorMessage. catch -> request_failed message. Retry button on error that re-runs loadQueue.
- [ ] Renders StaffProofQueue (onSelect sets the selected item from items by auctionId). Detail placeholder in this slice: when an item is selected show a one-line summary ("Review panel follows" is not shippable; instead Task 7/8 replace this line in the same PR stack, so keep the summary minimal and remove it in Task 7). Include logout button (staff session logout -> goto /staff/login).
- [ ] Spec: page needs jsdom + mocked api; if page-level test is flaky in this repo, cover via StaffProofQueue + StaffMediaViewer + StaffReviewActions specs and a manual checklist (login -> queue load -> empty/error states). Prefer component specs over page spec, matching athlete /account/proofs which has no page spec.
- [ ] `npm run check` + vitest for staff files. Stage.

## Task 7 (C): media viewer

**Files:** web/src/lib/staff/StaffMediaViewer.svelte (+spec).

- [ ] Props: { item: StaffProofItem, api: StaffProofApi }. Fetches getMediaUrl(item.auctionId) on mount and when item changes; stores { url, expiresAt } or error string. While loading shows role=status "Loading media...".
- [ ] Renders: PHOTO -> <img src={url} alt="Sponsorship proof" referrerPolicy="no-referrer" />; VIDEO -> <video src={url} controls referrerPolicy="no-referrer" /> plus <a href={url} download>Download original</a> fallback in both cases. Shows mediaKind, contentType, size, and "Link expires {time}" from expiresAt.
- [ ] Expiry: a timer (setInterval 5s or setTimeout) checks expiry; when expiresAt is <60s away it re-fetches once; when past expiresAt and re-fetch has not completed, it clears the src and shows "Media link expired. Reloading..." then the fresh URL. Cleanup on unmount / item change with onDestroy / $effect cleanup.
- [ ] Error state: on !ok shows staffProofErrorMessage with a Reload button (especially proof_not_found, which also signals staleness; page handles queue refresh on the action path, viewer only reports).
- [ ] Spec: photo renders img with no-referrer; video renders video + download; expired expiresAt (fake timers) triggers refetch and expired placeholder; error shows message + Reload button calls api again; url is never written to localStorage/sessionStorage (assert none set) and never logged (no console calls) — cover by spying console and storage.
- [ ] Wire into +page.svelte replacing the Task 6 placeholder: render StaffMediaViewer for the selected item above the actions, with its own loading/error/expired states.

## Task 8 (C): review actions + stale handling

**Files:** web/src/lib/staff/StaffReviewActions.svelte (+spec); edits to web/src/routes/staff/proofs/+page.svelte.

- [ ] `StaffReviewActions.svelte` props: { item, } with its own api via authedStaffProofApi or injected api for tests. Renders approve and reject regions: Approve button (two-step inline confirm: first click arms "Approve?" state, second click submits), reject textarea (label "Reason for rejection", maxlength 500, trimmed validation: empty -> field error, >500 -> field error; submit disabled while invalid or pending) and Reject button.
- [ ] On submit it awaits api.approve / api.reject with item.mediaKey (and trimmed reason). On ok: calls onReviewed callback (page refreshes queue) and shows role=status "Approved." / "Rejected." for the brief moment before selection clears.
- [ ] On !ok with code in proof_not_found / proof_not_pending / proof_not_awaiting / proof_media_changed / proof_review_conflict: calls onStale(code) — page shows the stale message (role=alert), refreshes the queue, clears selection. On other errors shows staffProofErrorMessage inline without losing the selection. Catch-all maps to request_failed.
- [ ] Page edits: pass onReviewed (refresh queue + clear selection + status line) and onStale (show stale-review message + refresh + clear) into StaffReviewActions. Queue refresh helper re-runs loadQueue used by Task 6.
- [ ] Specs: approve sends reviewedMediaKey and calls onReviewed; reject blocks empty/overlong reason without calling api; reject sends trimmed reason; each 409 code calls onStale with the code and shows no success; generic error shows message and keeps selection (no onStale/onReviewed).
- [ ] Final verification: `cd web && npm run check`, full `npx vitest run`, manual end-to-end against local API (login, queue, view photo+video, approve removes item, reject with reason removes item, re-open second staff session approving the same auction shows stale message). `npm run verify` from repo root if configured for web. Stage; stop for /crit.

## Global constraints

- No backend edits; if a task appears to need one, stop and report instead of adding it (W1).
- tsconfig strict where web enforces it; explicit event handlers typed (SubmitEvent etc.), no untyped any crossing the API boundary (types above at the client edge only).
- Snake_case error codes verbatim from the API; UI copy maps them in the errors modules, never inline in components.
- Never log or persist signed URLs, refresh tokens, or passwords. `referrerPolicy="no-referrer"` on media elements.
- No nested function declarations in components; extract handlers as named functions. No double negation; prefer `x != null`.
- Verify each slice before staging: cd web && npm run check && npx vitest run (relevant specs, then full suite on the last slice).

## Self-review against spec

- W1 -> Task 1-2 use existing /staff/auth/*; no backend file in the map.
- W2-W3 -> Tasks 1-2 (staff BFF, cookie, session, authed-fetch reuse).
- W4 -> Tasks 3, 6-8 (routes /staff/login, /staff/proofs; no [auctionId] route).
- W5-W6 -> Tasks 2-3 (StaffLoginForm, StaffAuthGate, staff +layout.svelte).
- W7 -> Tasks 5-6 (StaffProofQueue cap/pendingTotal, page loading/error states).
- W8 -> Task 7 (viewer honors expiresAt, no-store, fallback download).
- W9 -> Task 8 (approve 2-step, reject 1-500, 204 refresh).
- W10 -> Task 8 (five stale codes -> message + refresh + clear; 401 gate redirect).
- W11 -> File map (lib/staff + lib/server/staff-*; no shared/ changes).
- Out of scope held: no cursor pagination (cap + pendingTotal only), no history table, no athlete notifications.

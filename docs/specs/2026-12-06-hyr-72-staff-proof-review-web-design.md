# HYR-72 Staff Proof Review Web Design

Ticket: HYR-72 "Staff web UI for proof review queue".
Depends on: HYR-28 (staff proof review API, controller now on main), HYR-29 (staff auth API), HYR-13 athlete web (pattern to copy).
Blocks: nothing. Frontend only.
Status: design decided by the planner without a live interview (subagent run). Disputed points are marked as judgment calls in section 9; no open question blocks the build.

## 1. Where HYR-28 left things

Verified in src/proofs/staff-proof-review.controller.ts, src/proofs/sponsorship-proof.service.ts, src/proofs/sponsorship-proof.db.ts, src/proofs/usecases/review-proof/review-proof.usecase.ts, and their DTOs:

- Routes exist on main:
  - GET /staff/proofs/awaiting-review -> 200 { items, pendingTotal }, Cache-Control no-store
  - GET /staff/proofs/:auctionId/media-url -> 200 { url, expiresAt, mediaKey, mediaKind, contentType }, no-store
  - POST /staff/proofs/:auctionId/approve -> 204, body { reviewedMediaKey }
  - POST /staff/proofs/:auctionId/reject -> 204, body { reviewedMediaKey, reason } (trimmed 1-500)
- All routes sit behind StaffGuard (bearer access token, audience hyrox-staff). Missing or wrong token returns 401 invalid_token. Reviewer id comes only from @CurrentStaffId(); the client never supplies it.
- Queue: reviewStatus = PENDING on outcome = AWAITING_PROOF, ordered submittedAt asc then id asc, hard cap 50 (AWAITING_REVIEW_LIMIT). pendingTotal is a separate count so a backlog beyond 50 is visible.
- Queue item shape (AwaitingProofRecord): { auctionId, athleteId, athleteName, raceName, raceDate, zone, bibNumber, mediaKey, mediaKind, contentType, sizeBytes, submittedAt, proofDeadlineAt }. No bidder identity or amounts.
- Media URL: 300s (PROOF_SIGNED_URL_TTL_SECONDS), expiresAt = now + TTL, works for a proof of any status. 404 proof_not_found when the proof row is missing.
- Concurrency: client echoes reviewedMediaKey (the item mediaKey it looked at). Server CAS-matches it; a miss is diagnosed by reading state and throwing one of: 404 proof_not_found; 409 proof_not_pending; 409 proof_not_awaiting; 409 proof_media_changed; 409 proof_review_conflict (fallback race, not listed in ticket acceptance but exists in review-proof.usecase.ts throwForMiss and must be handled like the other 409s). Reject with blank reason throws 400 rejection_reason_required at usecase level; the DTO trims and enforces 1-500 first (400 validation_failed), so the web sees validation_failed for length problems.
- HTTP mapping (src/common/domain-error.filter.ts): InvalidValueError -> 400, NotFoundError -> 404, ConflictError -> 409, UnauthorizedError -> 401. Body is always { statusCode, message: code, error }. Web reads message as the code via errorCode().

## 2. Where HYR-29 left things

Verified in src/staff-auth/staff-auth.controller.ts and staff-auth.service.ts:

- Login endpoints already exist on the API; no web login was built:
  - POST /staff/auth/login { email, password } -> 200 { accessToken, refreshToken, expiresIn, staff: { id, name, email } }. Throttle 5/min/IP. Unknown email runs dummy argon2 verify; wrong password and inactive staff both return 401 invalid_credentials.
  - POST /staff/auth/refresh { refreshToken } -> 200 { accessToken, refreshToken, expiresIn }. Throttle 10/min/IP. Reuse revokes all staff tokens (invalid_refresh_token).
  - POST /staff/auth/logout { refreshToken } -> 204. Revokes the presented refresh row.
  - GET /staff/auth/me (StaffGuard) -> { id, name, email } or 401 invalid_token.
- Access TTL default 900s (STAFF_JWT_TTL_SECONDS), refresh TTL 7 days (604_800s). Refresh token bytes 32 base64url, SHA-256 hex hash stored.
- Staff tokens carry audience hyrox-staff and issuer hyrox-api, verified by StaffGuard; the guard also checks staff is still active and issuedAt > tokensValidAfter (second precision, <= rejected). Staff tokens cannot be used on athlete routes and vice versa (separate secrets and audiences).

## 3. Where the web app left things

Verified in web/src/routes, web/src/lib/auth, web/src/lib/server, web/src/lib/proofs:

- No staff area exists. Grep for staff under web/src/routes returns nothing except copy text. The only session is the athlete one:
  - session.svelte.ts singleton holds accessToken in memory only, bootstraps by POST /session/refresh, fetches /auth/me for SessionAthlete. Lock hyrox-session-refresh coalesces concurrent refreshes. EXPIRY_MARGIN_MS 30s; authed-fetch refreshes preemptively and retries once on 401.
  - Refresh token lives only in httpOnly cookie hyrox_refresh, path /session, sameSite strict, Secure when !dev, 30d maxAge. Browser never sees the refresh token.
  - Login/signup/etc. go through BFF routes web/src/routes/session/*/+server.ts -> session-handlers.ts -> backend-auth.ts, which call the API server-side with X-Forwarded-For from getClientAddress() so API throttles stay per client IP (README notes /auth/* is not exposed publicly on the API ingress; the BFF is the public seam).
  - AuthGate.svelte gates athlete pages and redirects anonymous users to /login?next=. LoginForm.svelte validates with validateLogin (shared), shows authErrorMessage by code, handles 429.
  - Athlete proof pages call the API directly from the browser with the bearer token (authed-proof-api.ts -> proof-api.ts -> sendJson), never through the BFF. Only auth goes through the BFF.
- Test setup: web/package.json test script is vitest run; web/vite.config.ts sets jsdom, globals true, include src/**/*.spec.ts, setup via vitest-setup.ts; @testing-library/svelte 5 with userEvent. Component specs render with createFakeSession (web/src/lib/auth/test-session.ts) and fake CookieJar (web/src/lib/server/fake-jar.ts). Style: nested describe('when ...'), short it titles, same as backend.
- Athlete proof UI to mirror: /account/proofs/+page.svelte (AuthGate + load on authenticated effect), ProofList.svelte, proof-api.ts, authed-proof-api.ts, proof-types.ts, proof-errors.ts.

## 4. Goal

Staff can sign in on the web, see pending proofs oldest first (50 cap, pendingTotal shown), open one, view its media over a short-lived signed URL, approve it, or reject it with a reason. The available API already returns 204 for both decisions; the web must send back the item mediaKey it reviewed and handle the stale-review conflicts.

Out of scope (ticket): cursor pagination beyond the 50 cap, review history, athlete notifications. Also out: bib/result review UI (separate ticket), staff account administration, roles, per-reviewer assignment.

## 5. Decisions

| # | Topic | Decision |
|---|---|---|
| W1 | Backend work | None. No new API endpoint. Staff login reuses POST /staff/auth/login, /refresh, /logout and GET /staff/auth/me; review reuses the four /staff/proofs routes. Frontend work only. |
| W2 | Staff session | New parallel staff session under web/src/lib/staff/, mirroring session.svelte.ts: singleton in-memory access token, /staff/auth/me lookup ({ id, name, email }), own refresh lock hyrox-staff-session-refresh, 30s expiry margin. Deliberate duplication of the athlete session rather than generalizing it, so athlete auth cannot regress; generalize when a second staff surface (bib queue) arrives. authed-fetch.ts is session-agnostic (takes getAccessToken/isExpiringSoon/refresh) and is reused unchanged. |
| W3 | Cookie and BFF | New staff BFF mirroring the athlete one: POST routes /staff/session/login, /staff/session/refresh, /staff/session/logout -> staff-session-handlers.ts -> backend-staff-auth.ts, which call /staff/auth/* server-side with X-Forwarded-For. Staff refresh cookie hyrox_staff_refresh, path /staff/session, same flags as athlete (httpOnly, sameSite strict, same maxAge). Proof endpoints do NOT go through the BFF; browser calls them directly with the staff bearer, exactly like /athlete/proofs. |
| W4 | Routes | /staff/login (form) and /staff/proofs (queue + detail). No /staff/proofs/[auctionId] route: there is no single-proof GET, the queue item is the source of truth for reviewedMediaKey, and a deep link would have to re-fetch the queue to find the item anyway. The detail is a selected-item panel on /staff/proofs. |
| W5 | Login form | New StaffLoginForm.svelte beside LoginForm.svelte, reusing validateLogin, safeNext, auth-classes styles. Maps invalid_credentials (401) and 429 via a staff error map; no resend-verification branch (staff have no unverified state). |
| W6 | Auth gate | New StaffAuthGate.svelte (mirrors AuthGate.svelte, typed to the staff session, loginPath /staff/login). Staff layout web/src/routes/staff/+layout.svelte bootstraps the staff session on mount like the athlete root layout. |
| W7 | Queue UI | List renders zone label (BODY_ZONE_LABELS), athlete name, race name + date, bib number, mediaKind, size (MB), waiting time from submittedAt, proofDeadlineAt. Header shows "Showing N of M" when pendingTotal > items.length (i.e. capped). Selecting an item loads the detail; empty queue shows an empty state; load errors show the mapped message with a retry. |
| W8 | Media viewer | On selection the client fetches GET media-url (staff bearer) and renders <img> for PHOTO and <video controls> for VIDEO, plus a download link fallback (HEVC .mov may not play in-browser; storage sets Content-Disposition attachment). Honors expiresAt: viewer re-fetches when <60s remain and clears with an "expired, reload" state when past expiry. Signed URL is kept in component state only, rendered with referrerPolicy="no-referrer", never logged or persisted. |
| W9 | Approve / reject | Buttons in the detail panel send { reviewedMediaKey: item.mediaKey } (plus trimmed reason for reject). Reject reasons are client-validated trimmed 1-500; the textarea/input has maxlength 500 and the submit button disables when the trimmed reason is empty or too long (server re-validates). Success (204) refreshes the queue, clears the selection, and shows a status line. A confirm step is only required to avoid an accidental approve (inline two-step confirm on Approve; reject needs the reason, which is itself a check). |
| W10 | Stale handling | On 409 proof_media_changed, proof_not_pending, proof_not_awaiting (or proof_review_conflict), show the stale-review message, refresh the queue, and clear the selection so the staff re-reads fresh media before deciding. On 404 proof_not_found do the same. On 401 invalid_token (or not_authenticated from authed-fetch) redirect to /staff/login?next=/staff/proofs. |
| W11 | File placement | web/src/lib/staff/ holds staff proof types/api/errors + authed wrapper (mirroring lib/proofs), and staff auth types/api/errors/session/gate/form. web/src/lib/server/ gains backend-staff-auth.ts, staff-session-handlers.ts, staff-session-handlers.app.ts (mirroring the athlete trio). No shared/ changes; BODY_ZONE_LABELS and proof-media constants are already shared. |

## 6. HTTP contract the web consumes

Staff auth (via staff BFF; BFF returns { accessToken, expiresIn, staff } without refresh token):

| Route | Body | Success | Errors |
|---|---|---|---|
| POST /staff/session/login -> POST /staff/auth/login | { email, password } | 200 grant | 401 invalid_credentials, 429, 400 validation_failed |
| POST /staff/session/refresh -> POST /staff/auth/refresh | cookie | 200 new grant | 401 invalid_refresh_token (BFF clears cookie) |
| POST /staff/session/logout -> POST /staff/auth/logout | cookie | 204 | best effort, cookie always cleared |

Staff proofs (direct, staff bearer):

| Route | Body | Success | Errors |
|---|---|---|---|
| GET /staff/proofs/awaiting-review | none | 200 { items, pendingTotal }, no-store | 401 invalid_token |
| GET /staff/proofs/:auctionId/media-url | none | 200 { url, expiresAt, mediaKey, mediaKind, contentType }, no-store | 401, 400 validation_failed, 404 proof_not_found |
| POST /staff/proofs/:auctionId/approve | { reviewedMediaKey } | 204 | 401, 400, 404 proof_not_found, 409 proof_not_pending / proof_not_awaiting / proof_media_changed / proof_review_conflict |
| POST /staff/proofs/:auctionId/reject | { reviewedMediaKey, reason } | 204 | same as approve, plus 400 validation_failed / rejection_reason_required |

Dates arrive as ISO strings (Nest JSON serialization of Date); the queue computes waiting and deadline labels client-side from submittedAt / proofDeadlineAt.

## 7. Error handling

| Code | Status | Where | Web behavior |
|---|---|---|---|
| invalid_credentials | 401 | staff login | "Email or password is incorrect." |
| invalid_token | 401 | /staff/auth/me, /staff/proofs/* | Session gone; redirect /staff/login?next=... (authed-fetch refresh retry first) |
| invalid_refresh_token | 401 | staff refresh | BFF clears cookie; session becomes anonymous |
| proof_not_found | 404 | media-url, approve, reject | Stale message + queue refresh + selection cleared |
| proof_not_pending | 409 | approve, reject | "Already reviewed by someone else." + refresh + clear |
| proof_not_awaiting | 409 | approve, reject | "No longer waiting for proof." + refresh + clear |
| proof_media_changed | 409 | approve, reject | "The athlete submitted new media." + refresh + clear |
| proof_review_conflict | 409 | approve, reject | Same stale path (lost race) |
| validation_failed | 400 | approve, reject (key/reason) | Action-area message; reason errors surface inline |
| rejection_reason_required | 400 | reject (defense) | Same inline reason message |
| 429 | 429 | login, refresh | "Too many attempts. Wait a minute and try again." |
| request_failed | 502/net | any | "We could not reach the server. Check your connection and try again." |

No new error codes are invented. Anything unmapped falls back to the generic message in the staff errors module.

## 8. Testing

Web only (vitest run, jsdom, globals). Mirror athlete specs; nested describe per condition, short outcome titles.

- Server: backend-staff-auth.spec.ts (posts to /staff/auth/* with X-Forwarded-For, 204 logout, error code propagation, network -> 502 request_failed); staff-session-handlers.spec.ts (cookie set/clear, 401 refresh clears cookie, malformed body -> 400 validation_failed).
- Client: staff-session.spec.ts (bootstrap, login holds token, refresh rotation, 401 -> anonymous, logout); staff-auth-api.spec.ts (same-origin staff BFF paths); authed-fetch reuse needs no new spec (covered by existing authed-fetch.spec.ts).
- Proof API: staff-proof-api.spec.ts (each of the four routes, URL encoding of auctionId, 204 = ok with undefined, error code/status propagation); staff-proof-errors.spec.ts (every code above maps to a message, 429 special case); staff errors + staff auth errors specs.
- Components: StaffLoginForm.spec.ts (valid login calls session.login with trimmed email + onsuccess; invalid_credentials shows message; field errors block submit); StaffAuthGate.spec.ts (anonymous redirects with next, authenticated renders, loading shows status); StaffProofQueue.spec.ts (items render oldest first as given, capped header, empty state, load error + retry); StaffMediaViewer.spec.ts (photo renders img, video renders video + download, expired expiresAt shows expired state, URL has referrerPolicy); StaffReviewActions.spec.ts (approve sends reviewedMediaKey, reject requires trimmed reason 1-500 and sends it, each 409 code refreshes with stale message).
- Checks before staging: cd web && npm run check (svelte-check), npx vitest run for the new specs, full npm run test. Manual: staff login against local API, queue fetch, photo/video view, approve -> item disappears, reject with reason -> item disappears, double-review simulation shows stale message.

## 9. Size and split

About 2,100 lines including tests (docs excluded), frontend only, over the 800 cap. Three stacked slices; single actor (staff); no backend slice. See the plan for slices A-C.

## 10. Judgment calls (resolved by the planner)

1. Staff session duplicates the athlete session instead of generalizing it. Reason: a shared generic session risks auth regressions and the staff identity shape differs (no verification fields). Revisit when the bib queue lands.
2. Detail lives as a panel on /staff/proofs rather than its own route. Reason: no detail GET exists; the queue item already carries everything including reviewedMediaKey, and a route would re-fetch the queue regardless.
3. Approve gets an inline confirm ("Approve this proof?") while reject relies on the reason textarea + disabled empty submit. Reason: reject is already deliberate; approve is one click and payout-affecting (HYR-14 consumes PROOF_APPROVED).
4. No new backend endpoint, including no staff BFF secrets or direct API exposure. Reason: cookie stays httpOnly through the same BFF seam as athletes; proof reads need only the bearer and follow the athlete /athlete/proofs pattern.
5. Media viewer re-fetches at 60s remaining rather than showing a countdown. Reason: simpler, and TTL is 300s; a visible countdown adds noise for a control that rarely hits the boundary.

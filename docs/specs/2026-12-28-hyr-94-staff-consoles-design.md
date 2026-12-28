# HYR-94 Staff Consoles Design

Ticket: HYR-94 "feat(web): staff bib/result/dispute/strike consoles".
Related: HYR-117 (staff queue labels and dollars at risk), HYR-112 (staff ban/unban and flagged-charge view).
Depends on: HYR-28/72 (proof review), HYR-87 (blocked payouts), HYR-19 (disputes), HYR-17 (strikes), HYR-29 (staff auth).
Status: designed by the planner without a live interview (subagent run). Judgment calls are listed in section 11; none block the build.

## 1. Where things stand (verified in code)

Backend staff routes on main, all behind `StaffGuard`, actor from `@CurrentStaffId()`:

| Area | Routes | Notes |
|---|---|---|
| Bib | `GET /staff/race-entries/awaiting-review` (bare array, cap 50, no total), `GET :id/verification-document-url`, `POST :id/verification/approve`, `POST :id/verification/reject` | Item: raceEntryId, athleteId, athleteName, raceId, raceName, raceDate, bibNumber, documentKey, submittedAt. No division, no total. Documents can be JPEG, PNG, WebP or PDF (sniffer). |
| Result | `GET /staff/race-results` -> `{ items }` (cap 50), `GET :id` (detail with signed photoUrl), `POST :id/approve`, `POST :id/reject` | List item has no athleteId, bib or total. Review CAS uses `submittedAt`. |
| Dispute | `GET /staff/disputes/awaiting-arbitration` -> `{ items, pendingTotal }` (cap 50), `GET :id`, `POST :id/claim`, `POST :id/refund`, `POST :id/uphold` | List item has wonBidAmountCents, outcome, athlete. Detail has bidder, wonBid, escrow, proof. Claim, refund and uphold do not take `StaffId`. |
| Strike | `GET /staff/athletes/:id/strikes` -> `{ strikes, activeCount, isBanned, bannedAt, banReason }`, `POST /staff/strikes/:id/reverse` | Reverse auto-lifts a strike-limit ban. No cross-athlete list, no athlete lookup. |
| Proofs | existing, unchanged | `{ items, pendingTotal }`. |
| Blocked payouts | `GET /staff/blocked-payouts`, `POST :raceEntryId/nudge` | `{ items, total }`. Readiness (`connectStatus`) present, dollars absent. |
| Settlements | `POST /staff/settlements/:auctionId/fail-payment`, `adopt-charge` | No web UI; in the audit inventory only. |

Web: `web/src/routes/staff/{login,proofs,blocked-payouts}`, `web/src/lib/staff/*` (StaffAuthGate, StaffMediaViewer, StaffReviewActions, StaffProofQueue, StaffBlockedPayoutList, `authed-staff-*-api.ts`, per-domain `*-types/api/errors`), nav in `web/src/lib/shell/nav-model.ts` (`STAFF_LINKS` has two entries), tokens in `web/src/lib/ui/ui-classes.ts`. Existing pages are single-column `max-w-4xl`, hand-rolled per page, loading/error inline, no filters, no confirm dialog (proofs uses an arm-then-click approve).

## 2. Audit-log finding (must read)

There is no staff audit log: no table, no service, no interceptor. Today's "audit" is two ad-hoc mechanisms:

1. A staff id persisted on the mutated row: proofs `reviewedBy`, bib `verifiedBy` (set on approve and reject), results `reviewedBy`, strike `reversedBy`, nudge `payoutLastNudgedBy`. Overwritten on any later action; no history.
2. A structured `Logger.warn` line, only for nudge (`payout_staff_action ...`) and settlement fail/adopt (`settlement_staff_action ...`). Logs are not a durable audit store.

Mutations with no actor recorded anywhere (gap): dispute `claim`, `refund`, `uphold` (controller never receives `StaffId`; `Dispute` has no resolvedBy). Mutations with actor on the row only, no log line: proof, bib, result approve/reject; strike reverse (logs only when it lifts a ban). Settlement fail/adopt: log line only, nothing persisted. Staff creation via CLI (`staff-admin`) is out of band and not audited (flagged, not fixed here).

Existing staff mutations (13): proofs approve/reject, bib approve/reject, result approve/reject, dispute claim/refund/uphold, strike reverse, blocked-payout nudge, settlement fail-payment/adopt-charge. Of these, 3 have no actor trace and 10 have a partial one. This ticket adds new mutations of its own: none (see 3), so the requirement "all staff mutations audited" is delivered by closing the 13 existing ones and by a guard test that fails the build when a future staff mutation is added without audit metadata.

## 3. Scope classification

In scope (extension of HYR-94):
- Four consoles: bib review, result review, dispute arbitration, athlete strikes (list, detail, reverse).
- Staff nav linking every console.
- Labelled counters and dollars on staff cards, payout readiness, $ held per athlete.
- Minimal backend gaps listed in 5, plus audit logging for every staff mutation (requested by the coordinator).

New feature, recommend separate tickets (not absorbed):
- Add strike manually, ban and unban an athlete, flagged-charge view: HYR-112. UI here shows ban state read-only and keeps the existing reverse action.
- Audit-log read UI or export, per-action reasons on strike reversal (no API field today).
- Cursor pagination beyond the 50 cap, review history screens.

## 4. Goals and non-goals

Goals: staff clear each queue oldest first, see why an item is waiting and what money is attached, and take irreversible actions only through an explicit confirm. Every console follows one list/detail pattern with the same states. Everything staff do is attributable.

Non-goals: roles or per-reviewer assignment, reassigning disputes (claim stores no owner), notifications, a staff home dashboard with queue counts, refactoring the three existing staff pages beyond a label pass.

## 5. Backend design

All new code follows the hexagonal split (service has no ORM import, `*.db.ts` is the only ORM file, usecases only where several intents are routed), explicit return types, branded ids, snake_case error codes with the readable detail in the logger, no barrels, no comments by default.

### 5.1 Staff audit log (new module `src/staff-audit/`)

- Prisma model `StaffActionLog` -> table `staff_action_logs`: `id` cuid, `staffId` (FK `StaffMember`), `action` string (`proof.approve`, `bib.reject`, `result.approve`, `dispute.refund`, `strike.reverse`, `payout.nudge`, `settlement.adopt_charge`, `bib.document_view`, ...), `targetType` string, `targetId` string, `detail` Json nullable, `createdAt` timestamptz default now. Indexes `(staffId, createdAt)` and `(targetType, targetId)`.
- Decorator `@StaffAudited({ action, targetType, targetParam, bodyFields? })` sets route metadata. A global `StaffAuditInterceptor` (registered with `APP_INTERCEPTOR`) acts only on routes with that metadata: after the handler resolves successfully it calls `StaffAuditService.record(...)`, which calls `StaffAuditDb.insert(...)`. The staff id comes from the request the guard already populated. `bodyFields` is a whitelist of free-text fields to keep in `detail` (`reason`, `resolutionNotes`), never document or media keys.
- Failed requests (4xx/5xx) are not recorded in the table; the existing warn logs cover them.
- If the audit insert fails, the error is logged at error level with the full entry as a `staff_audit_write_failed` line and the request still succeeds (the mutation has already committed; failing would invite a conflicting retry). This is a documented gap, see 11 (A1).
- Guard test (`staff-audit.coverage.spec.ts`): scans every `*.controller.ts` under `src` that references `StaffGuard`, and fails if any POST/PUT/PATCH/DELETE handler lacks `@StaffAudited` metadata. Staff auth routes (`login`, `refresh`, `logout`) are not behind `StaffGuard` and are exempt by construction.
- Also audited: `GET :raceEntryId/verification-document-url` as `bib.document_view` (identity documents are sensitive; one decorator).

### 5.2 Queue contract changes (additive unless stated)

- Bib `GET /staff/race-entries/awaiting-review`: BREAKING shape change from bare array to `{ items, pendingTotal }`, items gain `division`. Safe: the only consumer is the new web page. `pendingTotal` is a separate count, as proofs and disputes already do.
- Result `GET /staff/race-results`: adds `pendingTotal`; items and detail gain `athleteId`, `bibNumber`, `bibVerificationStatus`.
- Blocked payouts: items gain `amountAtRiskCents` (sum of won-bid amounts on that entry's `blockedApproved()` auctions). Gross, before fees.
- Dispute detail: gains `athlete.connectStatus` and `payout: { transferred: boolean }` (true when `stripeTransferId` is set) so the UI can disable Refund before the API answers `dispute_refund_blocked`. List items unchanged (`wonBidAmountCents` already is dollars at risk).
- Strikes: `GET /staff/athletes/:id/strikes` gains `athlete: { id, name, email, connectStatus, heldCents }` and each strike gains `reversedBy`.

### 5.3 Staff athlete lookup (new, minimal)

`GET /staff/athletes?query=&filter=all|struck|banned&limit=` returns `{ items, total }`, cap 50, ordered banned first, then active strikes desc, then name. Item: `{ id, name, email, activeStrikes, isBanned, bannedAt, connectStatus, heldCents }`. `query` matches name or email case-insensitively (staff-only, so email in the response and search is acceptable). New module `src/staff-athletes/` with controller, service, `staff-athletes.db.ts`. `heldCents` is computed in the db by one grouped query over `approvedAwaitingPayout()` auctions (from `connect/payout-hold-filters`) summing the WON bid `amountCents`. Branded `AthleteId`, `Cents`; ORM casts only in the db file.

### 5.4 Not added

No add-strike, ban or unban endpoint (HYR-112). No dispute owner field. No contentType on `DocumentAccess` (the viewer degrades, see 6.4).

## 6. Web design

### 6.1 Shared kit (`web/src/lib/staff/kit/`)

- `StaffSplitView.svelte`: two panes (list left, detail right) from `md` (768px) up, stacked below; desktop-first, usable on a tablet in portrait because the list collapses to a full-width list and the detail replaces it with a Back button.
- `StaffFilterBar.svelte`: text search plus optional `select` filters, a labelled result count ("Showing 12 of 37 awaiting review"), and a clear button. Client-side over the loaded page for queues; server-side `query` for the athlete list.
- `StaffStateMessage.svelte`: loading (`role=status`), empty (what the queue means, e.g. "No bib documents awaiting review."), error (`role=alert`) with Retry.
- `StaffConfirmDialog.svelte`: native `<dialog>` via `showModal()` (focus trap and Escape for free), title, consequence text, optional required notes textarea with length cap, destructive or neutral confirm button, busy state, returns focus to the trigger.
- `StaffStat.svelte`: label/value pair; the only way numbers are rendered on cards, so no unlabelled number can appear. `formatCents` comes from `@hyrox-sponsor/shared/floor-price`.
- `StaffSignedImage.svelte`: signed-URL loader with the same expiry refresh as `StaffMediaViewer` (refresh under 60s, https only, reload on error) and an always-present "Open original" link; renders `<img>`, falling back to the link when the browser cannot render it (PDF). `StaffMediaViewer` stays untouched (proof types).
- `staff-selection.ts`: reads and writes `?selected=` through `$app/navigation` (`goto(href, { replace: true, reset: false })`, so selection does not add history entries or reset scroll) so a selection is deep-linkable and survives refresh.
- Tokens added to `ui-classes.ts` (a "staff" block): `STAFF_PAGE_CLASS` (full-width, `max-w-7xl`), `STAFF_PANEL_CLASS` (`bg-surface-muted` neutral, `border-line`, compact padding), `STAFF_ROW_CLASS` / `STAFF_ROW_SELECTED_CLASS` (dense, `min-h-11` hit target, `aria-current` styling), `STAFF_STAT_LABEL_CLASS`, `STAFF_STAT_VALUE_CLASS`. No volt, no hard shadows, no `CARD_BOLD`: calmer surfaces for long review sessions. Existing tokens (badges, banners, buttons, focus ring) are reused.

### 6.2 List/detail pattern (all queues)

Header (eyebrow "Staff", title, one-line subtitle) -> filter bar with labelled count -> split view. List rows: primary line (athlete), secondary (race, date), stats row (labelled), waiting age. Detail: summary stats, evidence (image or fields), action bar. After an action: success status message, selection cleared, list reloaded; stale-CAS errors map to a "someone else handled this" message and reload (same as proofs). Keyboard: rows are buttons in a `ul`; Arrow Up/Down move selection between rows, Enter opens, Escape clears detail (ignored while a dialog is open; the dialog handles its own Escape); all dialogs trap focus. When the selection clears (approve, reject, stale reload, Back, Escape) focus moves to the list heading; when it changes to a new entry focus moves to the detail pane. The success and stale notice live in an always-rendered `role=status` container so screen readers announce text changes. The armed approve button announces "Press Confirm approve again" through a polite live hint. The detail pane shows "Select an entry" on desktop when nothing is selected.

### 6.3 Consoles

| Route | Source | Row stats (labelled) | Detail and actions |
|---|---|---|---|
| `/staff/bibs` | bib list | Bib number, Division, Waiting | Signed document (`StaffSignedImage`), athlete and race, Approve (arm-then-click, matches proofs), Reject (dialog, reason required, 1-500). Echoes `reviewedDocumentKey`. |
| `/staff/results` | result list | Finish time, Division, Bib, Waiting | Proof photo, claimed time, proof URL link (opens `noopener`), bib verification status badge, Approve, Reject (dialog, reason). Echoes `submittedAt`. |
| `/staff/disputes` | dispute list | Won bid, Outcome, Waiting | Reason, auction, bidder, escrow captured, proof state, athlete payout readiness, Claim, Refund (dialog, Stripe refund warning, notes required in UI), Uphold (dialog, notes required in UI). Refund disabled with an explanation when `payout.transferred`. |
| `/staff/strikes` | athlete list | Active strikes, Held, Payout status | Row links to detail. Filter chips All / Struck / Banned, search by name or email. |
| `/staff/strikes/[athleteId]` | strikes + summary | Active strikes, Ban state, Held, Payout status | Strike table (reason, auction link text, date, state, reversed by/at), Reverse action per active strike (dialog, explains that reversing may lift a strike-limit ban). |

Existing pages get a label pass only (HYR-117): proofs "Showing X of Y awaiting review" already labelled; blocked payouts adds `Held (gross)` from `amountAtRiskCents`, `Payout status` badge, `Days waiting` and `Reminders sent` labels, and uses the staff tokens. No behavior change.

Result approval is deliberately not gated on bib verification status: an unverified bib shows a warning in the detail pane only, and staff may still approve.

### 6.4 States, errors, a11y

Every console implements: loading, empty, error with Retry, stale conflict, action error (`role=alert`), success (`role=status`). Error copy per domain in `staff-*-errors.ts` mapping the API snake_case codes (for example `dispute_already_resolved`, `dispute_refund_blocked`, `captured_amount_mismatch`, `strike_already_reversed`, `race_result_not_pending` equivalents read from the usecases). Visible focus ring (`FOCUS_RING_CLASS`), all controls reachable by keyboard, touch targets at least 44px on the tablet breakpoint, status colors always paired with text. Viewer degrades: if the browser cannot render a PDF, the "Open original" link remains.

### 6.5 Nav

`STAFF_LINKS` has four links in PR1 (Proofs, Bibs, Results, Blocked payouts) so no link points at a route that does not exist yet; PR2 re-adds Disputes and Strikes for six in total, in the order Proofs, Bibs, Results, Disputes, Strikes, Blocked payouts (the `/staff/strikes` link matches `[athleteId]` by prefix). Links carry no counts (avoids six requests per page load). The header's existing mobile staff menu is reused; screenshots verify six links do not wrap badly at 1024 and 768.

## 7. Testing

- Backend: unit specs per class (nested `describe` per condition), db specs against the mocked Prisma, `*.db.int.spec.ts` for the grouped held-cents query, athlete search filter, and the audit insert; contract specs for each changed response shape; the audit coverage spec; interceptor spec (success records, 4xx does not, insert failure is swallowed and logged).
- Web: spec per component and api file (vitest, testing-library), pages with `createFakeSession`-style helpers (`test-staff-session.ts`), nav-model spec updated, selection helper spec, dialog focus/Escape spec.
- Verification (done by `qa-verifier`, not the planner): backend `npm run lint`, typecheck, unit and integration; web `npm test`, `npm run check`, `npm run build`.

## 8. QA screenshots

Under `docs/qa/staff/`, committed (the `.context/` tree is git-excluded). Playwright (already installed under `.../montpellier/.context/tmp/pw/node_modules`) drives the web dev server against a mock API: copy `.../montgomery/.context/tmp/mock-api/server.mjs` to `.context/tmp/mock-api/server.mjs` in this workspace (never edit the original) and extend only the copy with the new `/staff/*` routes. Viewports: desktop 1280x900 and tablet 820x1180. Shots per console: list, selected detail, confirm dialog, empty, error; plus nav (desktop and tablet) and dollars/readiness cards.

## 9. Size and split

| Slice | Layer / actor | Est. lines (tests and docs included) | Depends on |
|---|---|---|---|
| S0 | docs (this spec and plan) | docs only | none |
| B1 audit log + decorate 13 mutations + doc-view | backend, staff | ~480 | none |
| B2 queue contracts: bib, result, blocked-payout amount | backend, staff | ~240 | none |
| B3 dispute detail, strikes summary, athlete lookup | backend, staff | ~480 | none |
| W1 staff UI kit, tokens, nav, label pass on existing pages | web, staff | ~600 | none |
| W2 bib + result consoles | web, staff | ~780 | B2, W1 |
| W3 dispute console | web, staff | ~460 | B3, W1 |
| W4 strikes console | web, staff | ~480 | B3, W1 |

Total about 3,500 lines (backend ~1,200, web ~2,300). This is well over the 800-line PR cap and over the coordinator's 1,500 threshold, so one PR is not an option. The coordinator's two-PR shape (PR1 bib+result, PR2 disputes+strikes) would land at roughly 1,600 and 1,900 lines, still over the hard cap, so the eight-slice split above is the recommendation. If two stacked PRs are still preferred, group as PR1 = B2 + W1 + W2 and PR2 = B1 + B3 + W3 + W4 and accept the size. Backend slices B1, B2, B3 are mutually independent and parallel; W1 is independent of all backend; W2/W3/W4 are parallel after their backend and W1. Follow-up tickets: HYR-112 (ban/unban/add strike/flagged-charge), audit-log viewer, in-transaction audit write (A1), reason capture on strike reversal, staff queue counters in nav, migrate proofs/blocked pages fully onto the kit.

## 10. Risks

- B2 changes the bib list from array to object; merge B2 and W2 in order, or W2 handles both shapes only if ordering cannot be guaranteed (not planned; B2 lands first).
- Global interceptor affects every staff route; the coverage and interceptor specs are the safety net, and the interceptor is inert without metadata.
- Six nav links on a narrow desktop header; verified by screenshots once PR2 lands, fallback is the existing mobile menu breakpoint.
- `heldCents` grouped query on a large auction table: covered by existing `(status, outcome)` access path and a 50-row cap on athletes; check the plan with `EXPLAIN` in the int spec only if slow.

## 11. Decisions made without the product owner

| # | Decision |
|---|---|
| D1 | Ban, unban, add strike excluded (HYR-112). UI is read-only for ban state. |
| D2 | No cursor pagination: caps stay at 50, total shown, filters client-side for queues; server `query` and `filter` only for the athlete list. |
| D3 | Audit via global interceptor + decorator + coverage test, not per-usecase calls, so no future mutation can skip it. |
| D4 | Audit rows written after commit; write failure logged, request not failed (A1). In-transaction audit is a follow-up. |
| D5 | Bib document views audited as reads. |
| D6 | Failed attempts are not recorded in the audit table. |
| D7 | Selection lives in `?selected=`; strikes detail is a real route. |
| D8 | Approve keeps the arm-then-click pattern; dialogs for reject, refund, uphold, reverse. Claim is single click. |
| D9 | Refund and Uphold require notes in the UI only (API field stays optional) so every irreversible decision has a written rationale in the audit detail. |
| D10 | Dollars are gross won-bid cents, labelled "Held (gross)"; fees are not netted. |
| D11 | Disputes can be decided from OPEN or ARBITRATION, matching the API; Claim is optional. |
| D12 | Nav has no counters. No staff home dashboard. |
| D13 | `StaffMediaViewer` untouched; a new `StaffSignedImage` serves bib and result media. |
| D14 | Strike reversal has no reason field (API has none). |

Open questions for the product owner: gross vs net dollars; whether reasons should be mandatory on strike reversal (needs API change); whether an audit read screen is wanted soon; whether HYR-112 should absorb the athlete lookup.

# HYR-94 Staff Consoles Implementation Plan

> For agentic workers: use `superpowers:subagent-driven-development` or `superpowers:executing-plans`. Steps use checkbox syntax. Test first (TDD), then implement, run the slice's tests, stage the changes and stop (do not commit; the user reviews with `/crit` first). Conventional commit titles are given per slice for when the user approves.

Spec: `docs/specs/2026-12-28-hyr-94-staff-consoles-design.md`.
Conventions that apply to every task: hexagonal service/db split (no ORM import in services), usecase folders only where noted, explicit return types, branded ids and `Cents`, snake_case error codes with readable detail in the class `Logger`, no barrels, no comments unless a non-obvious why, no single-letter names, blank line before `if/for/return/throw`, numeric separators on 5+ digit literals, `readonly` constructor properties, nested `describe` per condition with short `it` titles. No new dependencies (pinning rule not triggered).

## Proposed ticket split (read first)

Total estimate about 3,500 lines (tests and docs included), well over the ~800 line cap. Split into eight independently mergeable slices, one layer and one actor each. Backend slices are parallel; W1 is independent of backend; W2-W4 start after their backend and W1.

| Slice | Ticket title | Layer | Est. lines | Depends on | Conventional title |
|---|---|---|---|---|---|
| B1 | Staff audit log for every staff mutation | schema + backend | ~480 | none | `feat(staff): audit log every staff mutation` |
| B2 | Staff queue contracts: bib, result, blocked-payout dollars | backend | ~240 | none | `feat(staff): add totals, bib and dollars to review queues` |
| B3 | Staff dispute detail, athlete lookup, strike summary | backend | ~480 | none | `feat(staff): add athlete lookup, strike summary and dispute payout state` |
| W1 | Staff console UI kit, tokens, nav, label pass | web | ~600 | none | `feat(web): add staff console kit and nav` |
| W2 | Staff bib and result consoles | web | ~780 | B2, W1 | `feat(web): add staff bib and race result consoles` |
| W3 | Staff dispute console | web | ~460 | B3, W1 | `feat(web): add staff dispute arbitration console` |
| W4 | Staff strikes console | web | ~480 | B3, W1 | `feat(web): add staff strikes console` |
| FU | Follow-up tickets (not in this plan): HYR-112 ban/unban/add strike/flagged charge; audit-log viewer; in-transaction audit write; reason on strike reversal; nav counters; migrate proofs/blocked pages onto the kit | | | | |

Parallelism for dispatch: `backend-builder` takes B1, B2, B3 (independent, can run in parallel as three branches, or B1 then B2/B3). `frontend-builder` takes W1 immediately in parallel with backend, then W2, W3, W4 (parallel with each other once their dependency merged). Backend and frontend work split cleanly. Contracts below let W2-W4 be built against the mock API before B-slices merge.

Branch naming: per user rule the HYR-94 branch is `hyr-94` (zero padded to two digits is already two digits); sub-slice branches `hyr-94-b1` and so on, or one stacked chain in order B2, W1, W2 then B1, B3, W3, W4 if the coordinator wants two PRs (sizes about 1,600 and 1,900, over cap, not recommended). Move Linear ticket to In Progress when starting, In Review only when staged and ready for `/crit`.

## Contracts (frozen here so slices can run in parallel)

Money fields are integer cents (`Cents`). Dates are ISO strings in JSON.

- `GET /staff/race-entries/awaiting-review` -> `{ items: BibItem[], pendingTotal: number }`; `BibItem` = existing fields + `division: RaceDivisionCode`.
- `GET /staff/race-results` -> `{ items: ResultItem[], pendingTotal: number }`; `ResultItem` = existing + `athleteId`, `bibNumber: string | null`, `bibVerificationStatus: 'PENDING'|'VERIFIED'|'REJECTED'`. Detail `GET /staff/race-results/:id` gains the same three fields.
- `GET /staff/blocked-payouts` item gains `amountAtRiskCents`.
- `GET /staff/disputes/:id` gains `athlete.connectStatus` and `payout: { transferred: boolean }`.
- `GET /staff/athletes/:id/strikes` gains `athlete: { id, name, email, connectStatus, heldCents }`; each strike gains `reversedBy: string | null`.
- `GET /staff/athletes?query=&filter=all|struck|banned&limit=` -> `{ items: StaffAthleteItem[], total }`, `StaffAthleteItem = { id, name, email, activeStrikes, isBanned, bannedAt, connectStatus, heldCents }`.
- Audit: table `staff_action_logs`; no HTTP surface.

---

## Slice B1: Staff audit log (backend + schema, ~480 lines)

Files:
- Modify `prisma/schema.prisma` (model `StaffActionLog`, relation on `StaffMember`), create migration `prisma/migrations/20261228100000_add_staff_action_logs/migration.sql`.
- Create `src/staff-audit/staff-audited.decorator.ts`, `staff-audit.interceptor.ts`, `staff-audit.service.ts`, `staff-audit.db.ts`, `staff-audit.module.ts`, `staff-audit-entry.ts` (type), specs beside each, `staff-audit.db.int.spec.ts`, `staff-audit.coverage.spec.ts`.
- Modify `src/app.module.ts` (import module; `APP_INTERCEPTOR` provided inside `StaffAuditModule`).
- Modify the 7 staff controllers (proofs, race-entries, race-results, disputes, strikes, blocked-payouts, settlements): one decorator per mutation; plus doc-view GET.
- Dispute controller: no signature change needed; the interceptor reads the staff id from the request.

- [ ] B1.1 Schema and migration. Model: `id` cuid, `staffId`, `action`, `targetType`, `targetId`, `detail Json?`, `createdAt`; `@@index([staffId, createdAt])`, `@@index([targetType, targetId])`, `@@map("staff_action_logs")`. Run `npx prisma migrate dev --name add_staff_action_logs` locally against docker compose; check the generated SQL is additive only.
- [ ] B1.2 Failing spec for `StaffAuditDb.insert` (calls `prisma.staffActionLog.create` with the entry; returns void) and the int spec (row persists with FK to a seeded staff member).
- [ ] B1.3 Implement `StaffAuditDb`, then `StaffAuditService.record(entry)`: no ORM import; on db rejection logs `staff_audit_write_failed staff=... action=... target=... detail=...` at error level and resolves (never throws). Spec cases: `when the insert succeeds`, `when the insert fails` (logs error, does not throw).
- [ ] B1.4 Decorator `StaffAudited({ action, targetType, targetParam, bodyFields? })` with a typed metadata key; spec reads the metadata back.
- [ ] B1.5 Interceptor spec then impl. Cases: `when the route has no metadata` (passes through, service not called); `when the handler succeeds` (records staff id, action, target from route param, whitelisted body fields only, trims `detail` free text to 500 chars); `when the handler throws` (nothing recorded, error rethrown); `when recording fails` (response unaffected). Registered via `APP_INTERCEPTOR` in `StaffAuditModule`.
- [ ] B1.6 Decorate routes. Action names and targets:
  - proofs: `proof.approve`, `proof.reject` target `auction` param `auctionId`, reject `bodyFields: ['reason']`.
  - race-entries: `bib.approve`, `bib.reject` (`reason`), `bib.document_view` (GET) target `race_entry` param `raceEntryId`.
  - race-results: `result.approve`, `result.reject` (`reason`) target `race_result`.
  - disputes: `dispute.claim`, `dispute.refund`, `dispute.uphold` (`resolutionNotes`) target `dispute`.
  - strikes: `strike.reverse` target `strike` param `strikeId`.
  - blocked-payouts: `payout.nudge` target `race_entry`.
  - settlements: `settlement.fail_payment`, `settlement.adopt_charge` target `auction`.
- [ ] B1.7 `staff-audit.coverage.spec.ts`: read every `src/**/*.controller.ts` text containing `StaffGuard`, load the exported controller class, iterate prototype methods whose Nest method metadata is POST/PUT/PATCH/DELETE, and assert `@StaffAudited` metadata exists. Prove it bites: temporarily remove one decorator, see the spec fail, restore.
- [ ] B1.8 Update each existing controller spec only if the decorator changes behavior under test (it should not). Run `npm run lint`, `npx tsc -p tsconfig.typecheck.json`, unit tests, integration tests for `staff-audit`. Stage.

Acceptance: all 13 existing staff mutations and the bib document view produce one `staff_action_logs` row on success; coverage spec fails for an unannotated staff mutation.

## Slice B2: Queue contracts (backend, ~240 lines)

Files: `src/races/race-entry.db.ts`, `race-entry.service.ts`, `staff-race-entry-review.controller.ts` and specs; `src/race-results/race-result.db.ts`, `race-result.service.ts`, `staff-race-result-review.controller.ts` and specs; `src/auctions/usecases/staff-blocked-payouts/staff-blocked-payouts.usecase.db.ts`, `.usecase.ts` and specs (+ int spec).

- [ ] B2.1 Bib: failing spec expecting `{ items, pendingTotal }` and `division` on items; add `countAwaitingReview()` to `RaceEntryDb` (same `where` as the list), service returns the wrapper (parallel `Promise.all`), update controller return type and contract spec. Search `web/` and `src/` for other consumers of the bare array (expected none).
- [ ] B2.2 Result: add `countPending()` to `RaceResultDb`; extend `PendingResultRecord` and `StaffResultRecord` with `athleteId`, `bibNumber`, `bibVerificationStatus` (select from `raceEntry.athlete.id`, `raceEntry.bibNumber`, `raceEntry.verificationStatus`); brand `athleteId` through the db only; controller returns `{ items, pendingTotal }`; detail DTO gets the three fields.
- [ ] B2.3 Blocked payouts: `StaffBlockedRow.approvedAt` stays; add `amountAtRiskCents` by selecting each blocked auction's WON bid `amountCents` in `BLOCKED_SELECT` and summing in `toRow` (branded `Cents` via `money.ts` constructors, db file is the cast boundary); usecase `toItem` forwards it. Int spec: two blocked auctions of one entry sum; entry with none excluded as today.
- [ ] B2.4 Lint, typecheck, unit, int. Stage.

## Slice B3: Dispute detail, strikes summary, athlete lookup (backend, ~480 lines)

Files: `src/disputes/dispute.db.ts` (+spec, int spec), `dispute.service.ts` only if shape mapping lives there; `src/trust/strike.db.ts`, `trust.service.ts`, `staff-strike.controller.ts` (+specs); new `src/staff-athletes/{staff-athletes.module,staff-athletes.controller,staff-athletes.service,staff-athletes.db,dto/staff-athletes-query.dto}.ts` + specs + int spec; `src/app.module.ts`.

- [ ] B3.1 Dispute detail: failing db spec for `athlete.connectStatus` (reuse `connectStatus()` from `src/connect/connect-status.ts`, selecting the three Stripe connect columns) and `payout.transferred` (`auction.stripeTransferId !== null`). Update `DisputeDetail` type and `findDetail` select. Service and controller specs follow.
- [ ] B3.2 Held cents: add to a new `StaffAthletesDb` (and a narrow shared helper in `StrikeDb` is NOT used, to keep db surfaces separate) `heldCentsByAthlete(ids: AthleteId[]): Promise<Map<AthleteId, Cents>>` using a grouped Prisma query over auctions matching `approvedAwaitingPayout()` joined to the WON bid amount; int spec seeds a held and a paid-out auction and asserts only the held one counts.
- [ ] B3.3 Strike summary: `StrikeDb.findAthleteSummary` also selects `name`, `email`, Stripe connect columns; `StrikeDb.findByAthlete` adds `reversedBy`; `TrustService.listStrikes` merges `heldCents` by calling `StaffAthletesDb`-backed method through a small exported provider (import `StaffAthletesModule` into `TrustModule`, or expose `heldCentsFor(athleteId)` from `StaffAthletesService`). Choose the service call, keeping `TrustService` free of ORM. Spec cases: `when the athlete does not exist` (still `athlete_not_found`), `when the athlete has held funds`.
- [ ] B3.4 Athlete lookup: DTO validates `query` (trim, max 100), `filter` enum default `all`, `limit` 1-50 default 50. Db: where by `OR [name contains insensitive, email contains insensitive]` and filter (`struck` = active strikes > 0 via `strikeCount > 0`, `banned` = `isBanned`), order `isBanned desc, strikeCount desc, name asc`, `take limit`, plus `count`. Service builds items (`connectStatus()` mapping, `heldCents` from B3.2). Controller `GET /staff/athletes` behind `StaffGuard`, `Cache-Control: no-store`. Note the route must not collide with `GET staff/athletes/:athleteId/strikes`.
- [ ] B3.5 If B1 has merged, add `@StaffAudited` to no new route (all new routes are GET); the B1 coverage spec still passes. If B3 merges before B1, nothing to do.
- [ ] B3.6 Lint, typecheck, unit, int, stage.

## Slice W1: Staff kit, tokens, nav, label pass (web, ~600 lines)

All paths under `web/src`. Build against the contracts; no backend needed.

- [ ] W1.1 Tokens: add the staff block to `lib/ui/ui-classes.ts` (`STAFF_PAGE_CLASS`, `STAFF_PANEL_CLASS`, `STAFF_ROW_CLASS`, `STAFF_ROW_SELECTED_CLASS`, `STAFF_STAT_LABEL_CLASS`, `STAFF_STAT_VALUE_CLASS`); extend `ui-classes.spec.ts` to assert none contain `shadow-hard` or `volt` and all focusable ones include the focus ring class.
- [ ] W1.2 `lib/staff/kit/StaffStat.svelte` (+spec): renders `label` and `value`, value formatted by caller; spec that label is always present.
- [ ] W1.3 `StaffStateMessage.svelte` (+spec): variants `loading|empty|error`, roles `status|status|alert`, Retry button calls `onRetry`.
- [ ] W1.4 `StaffFilterBar.svelte` (+spec): props `query`, `onQuery`, `filters`, `countLabel`; search input labelled; count line announced via `aria-live="polite"`; clear button appears only when a filter is active.
- [ ] W1.5 `StaffConfirmDialog.svelte` (+spec): native `<dialog>` `showModal()`; props `open`, `title`, `consequence`, `confirmLabel`, `tone: 'neutral'|'destructive'`, `notes?: { label, required, max }`, `busy`, `error`, `onConfirm(notes)`, `onCancel`. Specs by condition: `when notes are required and empty` (confirm disabled), `when Escape is pressed` (cancel called), `when busy` (both buttons disabled), `after closing` (focus returns to trigger).
- [ ] W1.6 `StaffSplitView.svelte` (+spec): snippets `list` and `detail`, prop `hasSelection`, Back button below `md`; spec that detail pane has `aria-live` off and a heading focus on selection change.
- [ ] W1.7 `StaffSignedImage.svelte` (+spec): prop `load: () => Promise<ApiResult<{ url: string; expiresAt: string }>>`, `alt`; expiry refresh under 60s with the same interval pattern and `https://` guard as `StaffMediaViewer`; always shows "Open original"; on `img` error shows fallback text. Specs: loading, error with Reload, refresh before expiry (fake timers), non-https rejected.
- [ ] W1.8 `staff-selection.ts` (+spec): `readSelected(url)`, `selectedHref(url, id|null)`; pages use `goto(..., { replaceState: true, keepFocus: true, noScroll: true })`.
- [ ] W1.9 `lib/shell/nav-model.ts`: `STAFF_LINKS` -> Proofs `/staff/proofs`, Bibs `/staff/bibs`, Results `/staff/results`, Disputes `/staff/disputes`, Strikes `/staff/strikes`, Blocked payouts `/staff/blocked-payouts`. Update `nav-model.spec.ts` (all six present for staff mode, active state for `/staff/strikes/ath-1`, `homeHref` unchanged).
- [ ] W1.10 Label pass on `StaffBlockedPayoutList.svelte` (+ its spec and types: add `amountAtRiskCents?: number`, optional so W1 does not depend on B2): use `StaffStat` for Waiting sponsorships, Days waiting, Reminders sent, Held (gross, shown only when present), Payout status; swap card classes to staff tokens. Proofs queue: use staff tokens and keep copy; no behavior change. Update existing specs.
- [ ] W1.11 `npm run check`, `npm test`, `npm run build` in `web/`; stage.
- [ ] W1.12 QA harness (first time only, untracked): `mkdir -p .context/tmp/mock-api && cp /Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montgomery/.context/tmp/mock-api/server.mjs .context/tmp/mock-api/server.mjs`. Never edit the original. Add start script `.context/tmp/start-web.sh` pointing at this workspace's `web/` and a distinct port pair (for example API 3300, web 5380). Shoot nav + blocked payouts at 1280x900 and 820x1180 into `docs/qa/staff-consoles/w1-*.png` with Playwright from `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/montpellier/.context/tmp/pw/node_modules/playwright/index.mjs` (or `npx playwright` if installed). Check six nav links do not wrap badly at 1024 and 768.

## Slice W2: Bib and result consoles (web, ~780 lines)

Domain files follow the existing pattern: `staff-bib-types.ts`, `staff-bib-api.ts` (+spec), `authed-staff-bib-api.ts`, `staff-bib-errors.ts` (+spec), `StaffBibQueue.svelte`, `StaffBibReview.svelte` (+specs); same for `staff-result-*`. Routes `routes/staff/bibs/+page.svelte` and `routes/staff/results/+page.svelte` (+ page specs like `proofs-page.spec.ts`).

- [ ] W2.1 Bib api: `listAwaitingReview`, `getDocumentUrl(raceEntryId)`, `approve(raceEntryId, reviewedDocumentKey)`, `reject(raceEntryId, reviewedDocumentKey, reason)` using `sendJson`/`sendNoContent`; spec each URL, method, body, and error code mapping.
- [ ] W2.2 Bib errors: map codes read from `review-verification.usecase.ts` and the controller DTOs (not found, not pending, document changed, validation) plus session codes; stale set drives reload. Confirm the exact code strings by reading the usecase before writing the map.
- [ ] W2.3 `StaffBibQueue.svelte`: rows with athlete, race and date, stats Bib number / Division / Waiting; `StaffFilterBar` over race name text and division select; count label "Showing X of Y awaiting review"; arrow-key row navigation.
- [ ] W2.4 `StaffBibReview.svelte`: `StaffSignedImage` bound to `getDocumentUrl`, summary stats, Approve (arm then confirm, as proofs), Reject via `StaffConfirmDialog` with required reason (1-500). On stale code call `onStale`.
- [ ] W2.5 Bib page: `StaffAuthGate`, load on authenticated effect with `untrack`, selection via `?id=`, loading/empty/error via `StaffStateMessage`, success notice, stale message, `StaffSplitView`. Spec: loads and lists, selecting opens the viewer, approving reloads the list, stale shows message, error shows Retry.
- [ ] W2.6 Result: api `listAwaitingReview`, `getDetail(id)`, `approve(id, submittedAt)`, `reject(id, submittedAt, reason)`; errors from `review-race-result.usecase.ts`; queue rows with Finish time / Division / Bib / Waiting; filter by race and division; detail: signed photo from detail response (`photoUrl`, `photoUrlExpiresAt`, refetch detail to refresh), claimed time formatted `h:mm:ss`, proof link `rel="noopener noreferrer"`, bib verification badge (warn if not VERIFIED, with text "Bib not verified yet"); Approve and Reject as in bibs.
- [ ] W2.7 Page specs for results, same cases. `npm run check`, `npm test`, `npm run build`.
- [ ] W2.8 Extend the mock server copy with `/staff/race-entries/*` and `/staff/race-results/*` (list, detail/doc url, 204 on actions, one error scenario via query flag). Screenshots to `docs/qa/staff-consoles/`: `bibs-list`, `bibs-detail`, `bibs-reject-dialog`, `bibs-empty`, `bibs-error`, same for results, desktop 1280x900 and tablet 820x1180. Inspect each image. Stage.

## Slice W3: Dispute console (web, ~460 lines)

Files: `staff-dispute-types.ts`, `staff-dispute-api.ts`, `authed-staff-dispute-api.ts`, `staff-dispute-errors.ts`, `StaffDisputeQueue.svelte`, `StaffDisputeDetail.svelte` (+specs), `routes/staff/disputes/+page.svelte` (+spec).

- [ ] W3.1 Api: `listAwaitingArbitration` (`{ items, pendingTotal }`), `getDetail`, `claim`, `refund(id, notes)`, `uphold(id, notes)`; body `{ resolutionNotes }`. Specs for URLs and bodies.
- [ ] W3.2 Errors: `dispute_not_found`, `dispute_already_resolved`, `dispute_not_actionable`, `dispute_refund_blocked`, `captured_amount_mismatch`, plus Stripe failure fallback copy. Stale set: not found, already resolved.
- [ ] W3.3 Queue rows: athlete, race, zone label (`BODY_ZONE_LABELS`), stats Won bid (`formatCents`) / Outcome / Waiting / Status (OPEN or ARBITRATION badge); filters by status and race text.
- [ ] W3.4 Detail: sections Dispute (reason, raised, status), Auction (zone, outcome, proof deadline), Money (Won bid, Captured, Payment intent id), Payout (athlete `connectStatus` badge, Held note, transferred warning), Proof (review status, link to `/staff/proofs` queue context text only), Athlete (name with link to `/staff/strikes/[athleteId]`). Actions: Claim (single click, hidden when status ARBITRATION), Refund (destructive dialog, text "Refunds the full captured amount to the bidder via Stripe. This cannot be undone.", notes required, disabled with explanation when `payout.transferred`), Uphold (dialog, notes required).
- [ ] W3.5 Page: same skeleton as W2; specs for claim, refund success, refund blocked message, uphold, stale reload, empty and error states.
- [ ] W3.6 Mock server copy: `/staff/disputes/*` including one transferred case and one 409 scenario. Screenshots: list, detail, refund dialog, blocked refund, empty, error; desktop and tablet. Stage.

## Slice W4: Strikes console (web, ~480 lines)

Files: `staff-strike-types.ts`, `staff-strike-api.ts`, `authed-staff-strike-api.ts`, `staff-strike-errors.ts`, `StaffAthleteList.svelte`, `StaffStrikeTable.svelte` (+specs), `routes/staff/strikes/+page.svelte`, `routes/staff/strikes/[athleteId]/+page.svelte` (+specs).

- [ ] W4.1 Api: `listAthletes({ query, filter })` building the query string, `getStrikes(athleteId)`, `reverse(strikeId)`. Specs: query encoding, filter default omitted.
- [ ] W4.2 Errors: `athlete_not_found`, `strike_not_found`, `strike_already_reversed`.
- [ ] W4.3 `StaffAthleteList.svelte`: server search with 300ms debounce (fake-timer spec), filter select All/Struck/Banned, row stats Active strikes / Held (gross) / Payout status with a Banned badge, link to detail; count label "Showing X of Y athletes". Deep-link `?q=&filter=`.
- [ ] W4.4 Detail page: header stats Active strikes (n of 3, from the policy constant duplicated in shared if present, else a local constant tested against the API example), Ban state with date and reason, Held (gross), Payout status; `StaffStrikeTable` columns Reason, Auction, Created, Status (Active or Reversed with by/at); Reverse button per active row opens `StaffConfirmDialog` ("Removes this strike from the active count. If it was the strike-limit ban, the athlete is unbanned."), reloads, shows notice; 409 `strike_already_reversed` reloads silently with message.
- [ ] W4.5 Specs for both pages incl. unknown athlete (404 state), empty strike history ("No strikes recorded."), banned state.
- [ ] W4.6 Mock server copy: `/staff/athletes`, `/staff/athletes/:id/strikes`, `/staff/strikes/:id/reverse`. Screenshots: list, filtered banned, detail active, detail banned, reverse dialog, empty, error; desktop and tablet. Stage.

---

## Cross-slice verification (for `qa-verifier`, not the planner)

- Backend: `npm run lint`, typecheck, unit, integration. Confirm `staff_action_logs` row appears for one action per area against local Postgres.
- Web: `npm run check`, `npm test`, `npm run build` in `web/`.
- Screens reviewed at 1280x900 and 820x1180; no unlabelled numbers on any staff card; keyboard pass (Tab order, Arrow keys, Escape in dialogs, focus return).

## Notes for the coordinator

- After this plan the user's global rule asks for a `show-me` visual check of the plan; the planner has not run it (subagent, no UI). Run it on this file if wanted before dispatch.
- Stage only; do not commit until the user has used `/crit`.

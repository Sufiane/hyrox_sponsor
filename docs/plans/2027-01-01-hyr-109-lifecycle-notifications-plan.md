# HYR-109 Lifecycle Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send branded HTML+text emails for the auction lifecycle gaps (outbid, proof approved/rejected, dispute raised/resolved) through one shared template, with opt-out for optional categories.

**Architecture:** A pure `renderEmail` + `composeMessage` in `src/notifications/` produce `OutboundMessage` with `text` and `html`. A `PreferenceAwareNotifier` decorator wraps the provider adapter and suppresses optional kinds for opted-out emails. Each event adds messages + a fire-and-forget notifier called after commit, following `expire-notifier.ts`.

**Tech Stack:** NestJS, Prisma, Jest, SvelteKit (slices 4b/6 only). No new dependencies.

**Spec:** `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/sacramento/docs/specs/2027-01-01-hyr-109-lifecycle-notifications-design.md`

## Global Constraints

- Conventional commits, lowercase imperative (`feat(notifications): ...`); end with the attribution line from the session.
- Hexagonal: `*.service.ts` / `*.usecase.ts` never import Prisma; only `*.db.ts` / `*.usecase.db.ts` do. Usecases live in `usecases/<name>/`.
- Explicit return types everywhere; no single-letter variables; no barrel files; snake_case error codes; `Logger` at throw sites.
- Brand emails via `normalizeEmail` at the db boundary; ids via `src/common/ids.ts`; money as `Cents`.
- No dependency additions (exact pins rule would apply otherwise).
- Comments only for non-obvious why. Jest `describe` per condition, `it` states outcome only.
- Links are plain app URLs built from `WEB_BASE_URL`; never a token.
- Notification failure must never fail the business operation: try/catch, `logger.warn` with error class only.
- Numeric separators for literals of 5+ digits.
- Each slice <= ~800 changed lines, independently mergeable.

---

## Proposed ticket split

| Slice | Ticket title | Layer / actor | Depends on | Est. lines |
|---|---|---|---|---|
| 1 | feat(notifications): shared branded email template and html sending | backend / all | none | ~350 |
| 2 | feat(notifications): email opt-out model and preference-aware notifier | schema + backend | 1 | ~450 |
| 3a | feat(notifications): notification preferences endpoints | backend / athlete + bidder | 2 | ~350 |
| 3b | feat(web): notification preference settings | web / athlete + bidder | 3a | ~350 |
| 4a | feat(bids): outbid email | backend / bidder | 1, 2 | ~300 |
| 4b | feat(proofs): proof approved and rejected emails | backend / staff action, athlete+bidder recipients | 1 | ~350 |
| 4c | feat(disputes): dispute raised and resolved emails | backend / bidder+athlete recipients | 1 | ~450 |
| 5 | refactor(notifications): move existing messages onto the shared template | backend | 1 | ~500 (mostly test touch-ups) |

Order: 1 -> (2, 4b, 4c, 5 in parallel) -> (3a, 4a after 2) -> 3b after 3a. Total about 3,100 lines. Slice 5 and 3a/3b can be deferred to follow-up tickets without blocking the gap-filling (4a-4c). Reminders, bounce handling, outbox, in-app centre are separate tickets (see spec section 4).

---

## Slice 1: shared template and html sending

### Task 1.1: message-format helpers

**Files:**
- Create: `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/sacramento/src/notifications/message-format.ts`
- Test: `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/sacramento/src/notifications/message-format.spec.ts`

**Interfaces:**
- Produces: `zoneLabel(zone: string): string`, `formatAmount(amountCents: Cents): string`, `formatDateTime(date: Date, timeZone: string): string`.

- [ ] **Step 1: failing test**

```ts
import { cents } from '../common/money';
import { formatAmount, formatDateTime, zoneLabel } from './message-format';

describe('zoneLabel', () => {
  describe('when the zone is known', () => {
    it('returns the friendly label', () => {
      expect(zoneLabel('LEFT_PEC')).toBe('left pec');
      expect(zoneLabel('ASS')).toBe('glutes');
    });
  });

  describe('when the zone is unknown', () => {
    it('lowercases and spaces the code', () => {
      expect(zoneLabel('NEW_ZONE')).toBe('new zone');
    });
  });
});

describe('formatAmount', () => {
  it('formats cents as dollars with two decimals', () => {
    expect(formatAmount(cents(941))).toBe('$9.41');
  });
});

describe('formatDateTime', () => {
  it('renders in the given time zone', () => {
    expect(formatDateTime(new Date('2026-11-09T18:00:00Z'), 'Europe/London')).toBe('November 9, 2026 at 6:00 PM');
  });
});
```

- [ ] **Step 2: run, expect FAIL** `npx jest src/notifications/message-format.spec.ts`
- [ ] **Step 3: implement** by moving the `ZONE_LABELS` map, `zoneLabel`, `formatAmount` verbatim from `src/auctions/usecases/expire-proofs/expire-messages.ts`, and adding:

```ts
export function formatDateTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(date);
}
```
(Adjust the expected string in the test to the actual `Intl` output in the runtime; it must be deterministic for the fixed zone.) Do not touch the existing copies yet (slice 5 removes them).
- [ ] **Step 4: run, expect PASS**
- [ ] **Step 5: commit** `feat(notifications): add shared message format helpers`

### Task 1.2: renderEmail

**Files:**
- Create: `src/notifications/email-template.ts`
- Test: `src/notifications/email-template.spec.ts`

**Interfaces:**
- Produces:
```ts
export type EmailContent = {
  preheader?: string;
  heading: string;
  paragraphs: string[];
  facts?: Array<{ label: string; value: string }>;
  cta?: { label: string; url: string };
  reference?: string;
  preferencesUrl?: string;
};
export function renderEmail(content: EmailContent): { html: string; text: string };
```

- [ ] **Step 1: failing tests** (each condition its own `describe`)

```ts
import { renderEmail } from './email-template';

const base = { heading: 'Outbid', paragraphs: ['First.', 'Second.'] };

describe('renderEmail', () => {
  describe('when only paragraphs and a reference are given', () => {
    it('renders text identical to the legacy format', () => {
      const { text } = renderEmail({ ...base, reference: 'auction-1' });

      expect(text).toBe('First.\n\nSecond.\n\nReference: auction-1');
    });
  });

  describe('when a cta is given', () => {
    it('adds the button to html and label plus url to text', () => {
      const { html, text } = renderEmail({ ...base, cta: { label: 'View auction', url: 'https://app.test/auctions/1' } });

      expect(html).toContain('href="https://app.test/auctions/1"');
      expect(text).toContain('View auction: https://app.test/auctions/1');
    });
  });

  describe('when the cta url is not http or https', () => {
    it('throws email_link_invalid', () => {
      expect(() => renderEmail({ ...base, cta: { label: 'x', url: 'javascript:alert(1)' } })).toThrow('email_link_invalid');
    });
  });

  describe('when content contains html', () => {
    it('escapes it in html and leaves text untouched', () => {
      const { html, text } = renderEmail({ heading: 'H', paragraphs: ['<script>x</script> & co'] });

      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;x&lt;/script&gt; &amp; co');
      expect(text).toContain('<script>x</script> & co');
    });
  });

  describe('when facts are given', () => {
    it('renders them as rows in html and Label: value lines in text', () => {
      const { html, text } = renderEmail({ ...base, facts: [{ label: 'Amount', value: '$9.41' }] });

      expect(html).toContain('Amount');
      expect(text).toContain('Amount: $9.41');
    });
  });

  describe('when preferencesUrl is given', () => {
    it('adds a manage preferences link to both parts', () => {
      const { html, text } = renderEmail({ ...base, preferencesUrl: 'https://app.test/account/notifications' });

      expect(html).toContain('href="https://app.test/account/notifications"');
      expect(text).toContain('https://app.test/account/notifications');
    });
  });

  describe('when preheader is given', () => {
    it('renders a hidden preheader span', () => {
      expect(renderEmail({ ...base, preheader: 'Preview' }).html).toContain('display:none');
    });
  });
});
```

- [ ] **Step 2: run, expect FAIL**
- [ ] **Step 3: implement.** Structure: `escapeHtml(value)` (`& < > " '`), `assertHttpUrl(url)` (throws `Error('email_link_invalid')`), `renderText(content)`, `renderHtml(content)`, and a `BRAND` const `{ name: 'HYROX Sponsor', accent: '#f5c400', ink: '#111111', background: '#f4f4f5' }`. `renderText` pushes blocks in order: paragraphs, facts lines joined by `\n`, `${cta.label}: ${cta.url}`, `Reference: ${reference}`, preferences line `Manage email preferences: ${url}`, then `join('\n\n')`. `renderHtml` returns a `<!doctype html>` document: outer 100% table with background colour, inner 600px table, header cell with wordmark text, `<h1>` heading, paragraphs as `<p>`, facts as a two-column table, CTA as an `<a>` styled as a button inside a table cell, footer with reference and preferences link. Inline styles only. Keep each helper under ~25 lines.
- [ ] **Step 4: run, expect PASS**
- [ ] **Step 5: commit** `feat(notifications): add branded email template renderer`

### Task 1.3: compose and html field

**Files:**
- Modify: `src/notifications/notifier.ts` (add `html?: string` to `OutboundMessage`)
- Create: `src/notifications/compose-message.ts`, `src/notifications/compose-message.spec.ts`
- Modify: `src/notifications/resend-notifier.adapter.ts` (body: `...(message.html == null ? {} : { html: message.html })`), `src/notifications/resend-notifier.adapter.spec.ts`

**Interfaces:**
- Consumes: `renderEmail`, `EmailContent`.
- Produces:
```ts
export function composeMessage(input: {
  kind: NotificationKind; to: NormalizedEmail; subject: string; idempotencyKey: string; content: EmailContent;
}): OutboundMessage;
```

- [ ] **Step 1: failing tests:** compose returns `kind/to/subject/idempotencyKey` unchanged and `text`+`html` from the renderer; Resend adapter spec: `when the message has html` body includes `html` and `text`; `when it has none` body has no `html` key.
- [ ] **Step 2: run, expect FAIL**
- [ ] **Step 3: implement** (`{ kind, to, subject, idempotencyKey, ...renderEmail(content) }`; adapter body change).
- [ ] **Step 4: run** `npx jest src/notifications` expect PASS
- [ ] **Step 5: commit** `feat(notifications): send html alongside text`

---

## Slice 2: opt-out model and preference-aware notifier

### Task 2.1: schema and migration

**Files:**
- Modify: `prisma/schema.prisma` (enum `NotificationCategory`, model `EmailOptOut` per spec 3.2)
- Create: `prisma/migrations/<timestamp>_email_opt_outs/migration.sql` via `npx prisma migrate dev --name email_opt_outs`

- [ ] Add model, generate migration, verify SQL creates enum, table and unique index `(email, category)`.
- [ ] Commit `feat(prisma): add email opt-out table`

### Task 2.2: category map

**Files:**
- Create: `src/notifications/notification-category.ts`, `.spec.ts`
- Modify: `src/notifications/notifier.ts` (add the new kinds from slices 4a-4c to `NotificationKind` in the slice that uses them, not here)

**Interfaces:**
- Produces: `type NotificationCategory = 'OUTBID' | 'REMINDERS'`; `categoryOf(kind: NotificationKind): NotificationCategory | null` backed by `Record<NotificationKind, NotificationCategory | null>` so a new kind fails to compile until categorised.

- [ ] Test: `when the kind is a reminder` returns `REMINDERS` for the four reminder kinds; `when the kind is transactional` returns `null` for `settlement_paid_bidder`, `athlete_password_reset`, `athlete_banned`.
- [ ] Implement, run, commit `feat(notifications): classify notification kinds by opt-out category`

### Task 2.3: db and service

**Files:**
- Create: `src/notifications/email-opt-out.db.ts` (+ `.spec.ts`, `.int.spec.ts`), `src/notifications/email-preference.service.ts` (+ `.spec.ts`)

**Interfaces:**
- `EmailOptOutDb`: `exists(email: NormalizedEmail, category: NotificationCategory): Promise<boolean>`, `list(email): Promise<NotificationCategory[]>`, `add(email, category): Promise<void>` (upsert), `remove(email, category): Promise<void>` (deleteMany).
- `EmailPreferenceService`: `isOptedOut(email, category): Promise<boolean>`, `get(email): Promise<{ outbid: boolean; reminders: boolean }>` (true means "send"), `set(email, prefs: { outbid: boolean; reminders: boolean }): Promise<void>`.

- [ ] Tests first (mocked db): `get` maps absence of a row to `true`; `set` with `outbid:false` calls `add('OUTBID')` and with `true` calls `remove`. Int spec against the test DB for upsert idempotence.
- [ ] Implement, run, commit `feat(notifications): add email preference service and db`

### Task 2.4: decorator and module wiring

**Files:**
- Create: `src/notifications/preference-aware-notifier.ts` (+ `.spec.ts`)
- Modify: `src/notifications/notifications.module.ts` (import `PrismaModule`; provide `EmailOptOutDb`, `EmailPreferenceService`; factory wraps chosen adapter; export `EmailPreferenceService`), `notifications.module.spec.ts`

**Interfaces:**
- `PreferenceAwareNotifier extends Notifier` with ctor `(inner: Notifier, preferences: EmailPreferenceService)`; `send` logic: `const category = categoryOf(message.kind); if (category !== null && await this.optedOut(message.to, category)) { log; return; } await this.inner.send(message);` where `optedOut` catches errors, warns, returns `false` (fail-open).

- [ ] Tests: `when the kind is optional and the email opted out` inner not called; `when the kind is mandatory` inner called and preferences not queried; `when the lookup throws` inner called; `when not opted out` inner called.
- [ ] Implement, run `npx jest src/notifications`, commit `feat(notifications): suppress opted-out optional emails`

---

## Slice 3a: preference endpoints (backend)

Files (create): `src/notifications/notification-preferences.controller.ts`-style controllers split per actor: `src/athletes/athlete-notification-preferences.controller.ts` (athlete JWT guard as in `athlete-proof.controller.ts`, uses athlete email) and `src/bidder-portal/bidder-notification-preferences.controller.ts` (bidder token via `BidderTokenService.verify`, email from bidder read through the existing bidder-portal service/db). Shared DTO `src/notifications/dto/update-notification-preferences.dto.ts` (`outbid: boolean`, `reminders: boolean`, class-validator `@IsBoolean`). Modify the two owning modules to import `NotificationsModule`.

Task 3a.1: athlete `GET/PUT /athlete/notification-preferences` with controller spec (`when unauthenticated` 401; `when valid` returns prefs; `when PUT` calls `set` with the athlete email). Task 3a.2: bidder `GET/PUT /bidder/notification-preferences` same shape (`when token missing` 401). Commit per task: `feat(athletes): add notification preferences endpoints`, `feat(bidder-portal): add notification preferences endpoints`. Follow the TDD step pattern of Task 1.3. Check existing controller specs in those modules for the guard mocking pattern before writing.

## Slice 3b: web preferences (frontend)

Create `web/src/routes/account/notifications/+page.svelte` (+ `+page.server.ts` or client fetch matching `account/payouts`), `web/src/routes/bidder/notifications/+page.svelte`, spec files mirroring `account/profile/profile-page.spec.ts`; add a link to each from the profile page and bidder bids page. Two checkboxes ("Outbid alerts", "Reminders"), save button, success and error states. Tasks: athlete page then bidder page; tests `when the prefs load` boxes reflect state, `when saved` PUT called with both values. Commits `feat(web): add athlete notification settings`, `feat(web): add bidder notification settings`.

---

## Slice 4a: outbid email

### Task 4a.1: message

**Files:** Create `src/bids/usecases/place-bid/outbid-messages.ts`, `.spec.ts`. Modify `src/notifications/notifier.ts` (add `'bid_outbid_bidder'`), `src/notifications/notification-category.ts` (`bid_outbid_bidder: 'OUTBID'`).

**Interfaces:**
```ts
export type OutbidContext = {
  auctionId: AuctionId; outbidBidId: BidId; zone: string; raceName: string;
  bidderEmail: NormalizedEmail; newLeadingCents: Cents; webBaseUrl: string;
};
export function outbidMessage(context: OutbidContext): OutbidMessage /* OutboundMessage */;
```

- [ ] Tests: kind `bid_outbid_bidder`; `to` bidder; key `${outbidBidId}:bid_outbid_bidder`; subject contains zone and race; text contains `${webBaseUrl}/auctions/${auctionId}` and the new amount; html contains the preferences link `${webBaseUrl}/bidder/notifications`.
- [ ] Implement with `composeMessage`, copy from spec 3.4, `preferencesUrl` set. Commit `feat(bids): add outbid message`.

### Task 4a.2: data for the previous leader

**Files:** Modify `src/bids/usecases/place-bid/place-bid.usecase.db.ts` (+ specs): extend the previous-leader read inside the lock transaction to also select `bidder.email` (branded `normalizeEmail` at the db boundary) and `auction.raceEntry.race.name` and `auction.zone`; surface via `PreviousLeader` (`email`, `raceName`, `zone`) and `PlaceBidResult`.

- [ ] Db spec asserts the select shape and that `PreviousLeader.email` is normalized. Commit `feat(bids): read outbid bidder contact with the leader`.

### Task 4a.3: notifier and call site

**Files:** Create `src/bids/usecases/place-bid/outbid-notifier.ts` (+ spec) using the `ExpireNotifier` pattern (`notify(result, auctionId, webBaseUrl)` with try/catch warn); modify `place-bid.usecase.ts` (after `releasePrevious`, `await this.outbidNotifier.notify(...)` only when `previousLeader !== null` and the previous leader's bidder differs from the new bidder), `place-bid.module.ts` (import `NotificationsModule`, provide notifier, ConfigService is global), `place-bid.usecase.spec.ts`.

- [ ] Tests: `when there is a previous leader` notifier called once with their email; `when there is no previous leader` not called; `when the same bidder raises their own bid` not called; `when the notifier throws` bid still returned.
- [ ] Commit `feat(bids): email the previous leader when outbid`.

---

## Slice 4b: proof approved / rejected

### Task 4b.1: messages
Create `src/proofs/usecases/review-proof/review-proof-messages.ts` + spec. Kinds added to `NotificationKind`/category map (null): `proof_approved_athlete`, `proof_approved_bidder`, `proof_rejected_athlete`. Context `{ auctionId, zone, raceName, athleteName, athleteEmail, bidderEmail: NormalizedEmail | null, webBaseUrl, reason?: string, proofDeadlineAt: Date | null, raceTimezone }`. Exports `proofApprovedMessages(context): OutboundMessage[]` (bidder omitted when email null) and `proofRejectedMessage(context, reviewedAt: Date)`. Tests: recipients, kinds, keys (rejected key `${auctionId}:${reviewedAt.getTime()}:proof_rejected_athlete`), reason appears escaped in html, CTA links `/account/proofs` and `/bidder/bids`. Commit `feat(proofs): add proof review messages`.

### Task 4b.2: context read
Modify `review-proof.usecase.db.ts` (+ specs): add `findNotifyContext(auctionId): Promise<ReviewNotifyContext | null>` returning zone, race name, race timezone, proofDeadlineAt, athlete name/email, winning bidder email (from `currentLeadingBid` won bid), normalized at the boundary. Commit `feat(proofs): read review notification context`.

### Task 4b.3: notifier and call site
Create `review-proof-notifier.ts` (+ spec), modify `review-proof.usecase.ts` `execute` to call `notify` after `apply` succeeds (`applied === true`), swallow failures; modify `review-proof.module.ts`, `review-proof.usecase.spec.ts` (`when approved` sends athlete and bidder; `when rejected` sends athlete only; `when the review loses a race` sends nothing; `when sending throws` execute still resolves). Commit `feat(proofs): email athlete and bidder on proof review`.

---

## Slice 4c: dispute raised / resolved

### Task 4c.1: messages
Create `src/disputes/dispute-messages.ts` + spec. Kinds (mandatory): `dispute_raised_bidder`, `dispute_raised_athlete`, `dispute_resolved_bidder`, `dispute_resolved_athlete`. Context `{ disputeId, auctionId, zone, raceName, bidderEmail, athleteEmail, athleteName, webBaseUrl, amountCents, resolutionNotes: string | null }`; exports `disputeRaisedMessages(context)` and `disputeResolvedMessages(context, decision: 'REFUND' | 'UPHELD')`. Tests per decision (`when the decision is a refund` bidder copy mentions refund amount; `when upheld` mentions notes when present and omits the Notes sentence when null), keys `${disputeId}:<kind>`, bidder reason not included in athlete mail. Commit `feat(disputes): add dispute messages`.

### Task 4c.2: context reads
Add a narrow `findNotifyContext(disputeId | auctionId)` to `raise-dispute.usecase.db.ts` and reuse/extend `findResolveContext` in `resolve-dispute.usecase.db.ts` (already has `athleteEmail`, `athleteName`, `wonBid`; add bidder email and race name/zone). Specs updated. Commit `feat(disputes): read dispute notification context`.

### Task 4c.3: notifier and call sites
Create `src/disputes/dispute-notifier.ts` (+ spec, try/catch warn pattern). Call after `outcome.created` in `raise-dispute.usecase.ts`; after `outcome.resolved` in both `refund` and `uphold` branches of `resolve-dispute.usecase.ts` (the existing `notifyBan` keeps its own path; it is separate from this notifier). Modify the two module files to import `NotificationsModule` (resolve-dispute already has `Notifier`) and provide `DisputeNotifier`. Usecase specs: `when raised` both mails sent; `when raising fails` none; `when resolved by refund` both with refund copy; `when upheld` both with upheld copy; `when already resolved` none; `when send throws` operation still succeeds. Commit `feat(disputes): email both parties on dispute raised and resolved`.

---

## Slice 5: migrate existing builders onto the template

One task per file group, each: switch the builder to `composeMessage` with the same subject, paragraphs and key; keep the existing spec's `text` assertions unchanged (they must still pass, proving byte-compat) and add one `html` assertion (`contains` the reference and the CTA url if any); delete the local `ZONE_LABELS/zoneLabel/formatAmount` in favour of `message-format.ts`. Groups: (a) `expire-messages.ts`, `payout-messages.ts`; (b) `settlement-messages.ts`; (c) held/blocked/pre-open payout messages; (d) `athlete-ban-message.ts`, `auth-verification-messages.ts`, `auth-password-reset-messages.ts`, `staff-password-reset-messages.ts`, `bidder-recovery-messages.ts`. Optional-kind builders (`proof_deadline_reminder_athlete`, payout nudges) set `preferencesUrl`. Token-bearing messages (verification, reset, recovery, payment recovery) keep their existing links unchanged and set no preferences link. Check `LoggingNotifierAdapter` still redacts tokens (it operates on `text`, which is unchanged). Commits `refactor(notifications): move <group> messages onto the shared template`.

---

## Self-review

- Spec coverage: template 1.1-1.3; opt-out model, decorator 2.x; management endpoints 3a, web 3b; five gap events 4a-4c; migration slice 5; open decisions documented in spec section 6 and flagged in the report.
- Types: `composeMessage`, `EmailContent`, `NotificationCategory`, `categoryOf`, `EmailPreferenceService.get/set/isOptedOut` are used consistently across slices. New `NotificationKind` members are added in the slice that first sends them; the exhaustive `Record` in `notification-category.ts` forces the category entry in the same commit.
- Size estimates are rough; slice 4c is the largest and can split messages+reads from call sites if it exceeds ~800 lines.
- Slices 3a, 4b and 4c touch different modules and can be built in parallel after slice 1; slice 3b is the only frontend work.

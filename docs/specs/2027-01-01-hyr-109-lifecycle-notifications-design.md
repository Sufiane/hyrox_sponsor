# HYR-109 Auction lifecycle notifications and emails - design

Status: draft for review. Open decisions are listed at the end; each has a recommendation.

## 1. Goal

Every auction lifecycle event that matters to a bidder or athlete sends a branded email (HTML + plain text) built from one shared template. Optional categories respect an opt-out. No secrets or one-time tokens in any link that is not already part of an existing auth flow.

## 2. Audit of current state

Sending goes through `Notifier.send(OutboundMessage)` (`src/notifications/notifier.ts`). `OutboundMessage` is `{ kind, to, subject, text, idempotencyKey }`: plain text only. `ResendNotifierAdapter` posts `text` only; `LoggingNotifierAdapter` logs (dev default, `MAIL_PROVIDER=log`). Each module builds messages in a `*-messages.ts` file and sends from a `*-notifier.ts` or usecase. No preference or suppression model exists anywhere (`prisma/schema.prisma`, `src/`).

| Lifecycle event | Kind | Message builder | Sender | To | Format | Status |
|---|---|---|---|---|---|---|
| Outbid | none | none | `place-bid.usecase.ts` only marks `OUTBID` and releases the hold | previous leader (bidder) | - | GAP |
| Won, payment received | `settlement_paid_bidder` | `auctions/usecases/settle-auctions/settlement-messages.ts` | `settlement-notifier.ts` | bidder | text | covered (sent at settlement, not at close) |
| Won, sponsor notice | `settlement_paid_athlete` | same | same | athlete | text | covered |
| Won, fallback winner | `settlement_fallback_paid_bidder` | same | same | runner-up bidder | text | covered |
| Won, bank confirmation (SCA) | `settlement_action_required_bidder` | same | same | bidder | text, contains existing payment recovery link | covered |
| Payment failed | `settlement_failed_bidder`, `settlement_fallback_failed_bidder`, `settlement_failed_athlete` | same | same | bidder, athlete | text | covered |
| Proof deadline in 12h | `proof_deadline_reminder_athlete` | `auctions/usecases/expire-proofs/expire-messages.ts` | `expire-notifier.ts` | athlete | text | covered |
| Proof expired, refunded | `proof_expired_refund_bidder`, `proof_expired_refund_athlete` | same | same | bidder, athlete | text | covered |
| Strike ban | `athlete_banned` | `trust/athlete-ban-message.ts` | `expire-notifier.ts`, `resolve-dispute.usecase.ts` | athlete | text | covered |
| Proof approved | none | none | `proofs/usecases/review-proof/review-proof.usecase.ts` sends nothing | athlete, bidder | - | GAP |
| Proof rejected | none | none | same | athlete (with reason) | - | GAP |
| Dispute raised | none | none | `disputes/usecases/raise-dispute/raise-dispute.usecase.ts` | bidder (receipt), athlete (auction frozen) | - | GAP |
| Dispute resolved (refund / upheld) | none | none | `disputes/usecases/resolve-dispute/resolve-dispute.usecase.ts` sends only the ban mail | bidder, athlete | - | GAP |
| Payout sent | `payout_sent_athlete` | `payout-auctions/payout-messages.ts` | `payout-notifier.ts` | athlete | text | covered |
| Payout setup nudges | `auction_waiting_for_payouts`, `payout_setup_reminder`, `payout_setup_nudge` | `notify-held-auctions`, `notify-blocked-payouts`, `notify-pre-open-payouts` messages | their notifiers | athlete | text | covered |
| Auth | `athlete_email_verification`, `athlete_password_reset`, `staff_password_reset`, `athlete_signup_duplicate_notice`, `bidder_recovery_link` | `auth/*-messages.ts`, `staff-auth/`, `bidders/bidder-recovery-messages.ts` | auth services | athlete, staff, bidder | text, one-time token links | covered, out of scope |

Gaps to fill: outbid, proof approved, proof rejected, dispute raised, dispute resolved. "Won" and "payment failed" are already covered by settlement mails; a separate "you won" at auction close is not added (decision D2).

Side findings: `ZONE_LABELS`, `zoneLabel`, `formatAmount` are copy-pasted in `expire-messages.ts`, `settlement-messages.ts`, `payout-messages.ts`. Every send site swallows failures with `logger.warn`, so a mail failure never breaks the business operation; new senders follow the same rule.

## 3. Design

### 3.1 Shared branded template (`src/notifications/`)

- `email-template.ts`: pure `renderEmail(content: EmailContent): { html: string; text: string }`.
  ```ts
  type EmailContent = {
    preheader?: string;
    heading: string;
    paragraphs: string[];
    facts?: Array<{ label: string; value: string }>;
    cta?: { label: string; url: string };
    reference?: string;
    preferencesUrl?: string;
  };
  ```
- HTML: single-column table layout, 600px max width, inline styles only, text wordmark header (no image assets, nothing to host), system font stack, one CTA button, footer with reference and, when `preferencesUrl` is set, a "manage email preferences" link. Every interpolated value is HTML-escaped; `cta.url` must start with `http://` or `https://` or the renderer throws `email_link_invalid`.
- Text: paragraphs joined by blank lines, facts as `Label: value`, `cta.label: url`, then `Reference: id`. With no heading/facts/cta the output is byte-identical to today's `[...paragraphs, 'Reference: id'].join('\n\n')`, so existing messages can migrate without changing copy. The heading is not emitted in text (the subject carries it).
- `compose-message.ts`: `composeMessage({ kind, to, subject, idempotencyKey, content }): OutboundMessage` calls `renderEmail` and fills `text` and `html`.
- `message-format.ts`: `zoneLabel`, `formatAmount`, `formatDateTime(date, timeZone)` extracted from the three copies.
- `OutboundMessage` gains optional `html?: string`. `ResendNotifierAdapter` sends `html` when present alongside `text`. `LoggingNotifierAdapter` keeps logging `text` only. No new dependency (no MJML, no templating engine): the template is one small function and stays unit-testable.
- Brand: wordmark "HYROX Sponsor" (placeholder), accent colour and button colour in one `BRAND` constant. Exact colours and wordmark are for the user to confirm (D5).

### 3.2 Opt-out

Two categories of mail:

- Mandatory (always sent): anything tied to money, a dispute, proof review, account security, or a strike. This includes every "covered" row above except the reminders.
- Optional, user can opt out: `outbid` (new), `reminders` (`proof_deadline_reminder_athlete`, `auction_waiting_for_payouts`, `payout_setup_reminder`, `payout_setup_nudge`).

Model (minimal): one table keyed by normalized email, so it covers athletes and bidders with no FK.

```prisma
enum NotificationCategory { OUTBID REMINDERS  @@map("notification_category") }

model EmailOptOut {
  id        String               @id @default(cuid())
  email     String
  category  NotificationCategory
  createdAt DateTime             @default(now()) @map("created_at") @db.Timestamptz(3)

  @@unique([email, category])
  @@map("email_opt_outs")
}
```

Enforcement is central, not per sender: `NOTIFICATION_CATEGORY: Record<NotificationKind, NotificationCategory | null>` (compile-time exhaustive; `null` means mandatory). `PreferenceAwareNotifier` wraps the provider adapter in `NotificationsModule`. For a kind with a category it asks `EmailPreferenceService.isOptedOut(email, category)`; if opted out it logs `Notification <kind> suppressed key <key>` and returns without sending. Fail-open: if the lookup throws, send anyway (a reminder is cheaper than a lost mail). Hexagonal split: `email-opt-out.db.ts` (only Prisma file), `email-preference.service.ts` (no ORM).

Management surface: athlete (JWT) and bidder (bidder token) each get `GET` and `PUT` on a notification-preferences endpoint returning `{ outbid: boolean, reminders: boolean }` meaning "send". Web: a toggle panel on the athlete account and on the bidder portal. Footer link in optional mails is the plain URL of that page (`/account/notifications` for athletes, `/bidder/notifications` for bidders). No token in the link: the user signs in as usual (bidders via existing recovery flow). Consequence: no RFC 8058 one-click `List-Unsubscribe` header (D3).

### 3.3 New events

All senders follow the existing pattern: a small `<x>-notifier.ts` (or method on an existing notifier) wraps `notifier.send` in try/catch and logs `warn`, called after the business transaction commits. Idempotency keys include a stable id so retries never double send.

| Event | Kind(s) | To | Key | Link (plain app URL) | Category |
|---|---|---|---|---|---|
| Outbid | `bid_outbid_bidder` | previous leader | `${bidId}:bid_outbid_bidder` (the outbid bid id) | `${web}/auctions/${auctionId}` | OUTBID |
| Proof approved | `proof_approved_athlete`, `proof_approved_bidder` | athlete, bidder | `${auctionId}:proof_approved_<role>` | athlete `/account/proofs`, bidder `/bidder/bids` | mandatory |
| Proof rejected | `proof_rejected_athlete` | athlete, includes rejection reason | `${auctionId}:${reviewedAt ms}:proof_rejected_athlete` (a re-submission can be rejected again) | `/account/proofs` | mandatory |
| Dispute raised | `dispute_raised_bidder`, `dispute_raised_athlete` | both | `${disputeId}:dispute_raised_<role>` | `/bidder/bids`, `/account/proofs` | mandatory |
| Dispute resolved | `dispute_resolved_bidder`, `dispute_resolved_athlete` | both; copy varies for refund vs upheld | `${disputeId}:dispute_resolved_<role>` | same | mandatory |

Data needs: the outbid mail needs the previous leader's email and the race/zone names (extend `PreviousLeader` / the place-bid db read inside the existing lock transaction, no extra round trips after commit). Review-proof, raise-dispute and resolve-dispute need a narrow read of athlete and bidder emails, race name and zone (new methods on each usecase's own `*.usecase.db.ts`). Emails are branded `NormalizedEmail` at the db boundary as elsewhere.

Rejection reason and dispute resolution notes are staff-authored free text shown in the mail; they are escaped by the renderer. The dispute reason raised by the bidder is not echoed to the athlete (D4).

### 3.4 Placeholder copy (for review; kept short)

Tone: direct, no exclamation marks. Each mail: heading, 1-2 paragraphs, optional CTA, Reference footer.

- Outbid. Subject: `You have been outbid: {zone} at {race}`. Body: "Another bidder now leads the {zone} spot at {race} with {amount}. Your card hold was released. Bid again to take the lead back." CTA: "View auction".
- Proof approved, athlete. Subject: `Proof approved: {zone} at {race}`. Body: "Your proof for the {zone} spot at {race} was approved. Your payout follows once the review window passes." CTA: "View proofs". (Confirm the payout-timing sentence against the payout job, D6.)
- Proof approved, bidder. Subject: `Your sponsor proof is approved: {zone} at {race}`. Body: "{athlete} carried your logo at {race}. The proof was reviewed and approved. If something looks wrong you can open a dispute from your bids page." CTA: "View your bids".
- Proof rejected, athlete. Subject: `Proof rejected: {zone} at {race}`. Body: "Your proof was rejected. Reason: {reason}. Submit a new proof before {deadline}." CTA: "Submit new proof".
- Dispute raised, bidder. Subject: `Dispute received: {zone} at {race}`. Body: "We received your dispute. Payout is paused while our team reviews it. We will email you the decision." CTA: "View your bids".
- Dispute raised, athlete. Subject: `Dispute opened on your sponsorship: {zone} at {race}`. Body: "The sponsor opened a dispute. Your payout is paused until staff decide. You do not need to do anything now."
- Dispute resolved, bidder, refund. Subject: `Dispute resolved: refund issued`. Body: "Our team decided in your favour. {amount} is refunded to your card and takes a few business days to appear." Upheld: "Our team reviewed the dispute and kept the sponsorship as delivered. No refund is due. Notes: {notes}."
- Dispute resolved, athlete, refund. Body: "The dispute was resolved with a refund to the sponsor. No payout will be made for this spot." Upheld: "The dispute was resolved in your favour. Your payout continues."

## 4. Out of scope (follow-up tickets)

- Migrating the existing 10 message builders onto the template is in plan slice 5 (cheap because text output is identical); split to its own ticket if the user prefers to keep HYR-109 to new events only.
- Bounce and complaint handling (Resend webhooks, suppressing hard bounces).
- Outbox / retry queue for failed sends (today failures are logged and dropped).
- In-app notification centre.
- Reminders beyond the existing proof 12h reminder (ticket mentions them; asks for new cadence copy).
- One-click `List-Unsubscribe` header (needs signed token links).
- "You won" mail at auction close (settlement mails already cover it).
- Athlete "proof submitted" receipt, staff alert on dispute raised, race-verification and race-result review mails.

## 5. Testing

Jest, `describe` per condition. Template: escaping, url scheme rejection, text byte-compat with today's format, preheader/facts/cta presence or absence. Messages: kind, recipient, key, subject, link, html contains escaped reason. Notifier decorator: suppressed when opted out, sent when mandatory, fail-open on lookup error. Db specs follow the existing `*.db.spec.ts` (mocked Prisma) and `*.db.int.spec.ts` patterns. Usecases: send is called after commit; a throwing notifier does not fail the operation. Web: vitest component spec for the toggles.

## 6. Open decisions

- D1 Opt-out scope: recommend only `OUTBID` and `REMINDERS` are optional; payments, proof decisions, disputes, security stay mandatory.
- D2 Add a "you won" mail at close? Recommend no (settlement mail arrives within the settlement tick).
- D3 One-click unsubscribe: recommend skip now; footer links to a signed-in settings page to honour "no tokens in links".
- D4 Echo bidder's dispute reason to athlete? Recommend no.
- D5 Brand wordmark and colours: placeholders until confirmed.
- D6 Proof-approved athlete copy about payout timing: confirm.
- D7 Migrate existing builders in this ticket (slice 5) or a follow-up ticket.

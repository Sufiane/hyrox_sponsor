# Data retention policy

Status: DRAFT for approval. Defaults below were chosen without legal input; A1 to A5 and the day counts in A8 need business and counsel sign-off (spec open decisions D2 to D4). Spec: `docs/specs/2027-01-01-hyr-98-gdpr-export-delete-design.md`. Ticket: HYR-98.

## Retention assumptions

- A1. Financial and audit records are retained, not deleted, for 10 years after the auction closes: `auctions` money columns and outcome, `bids`, `escrow_transactions`, `disputes` (row, status, resolution), `strikes`, `stripe_webhook_events`, `staff_action_logs`. 10 years is the upper end of common EU accounting rules (FR 10, DE 8 to 10, IE 6); choosing the top of the range is the conservative legal choice. This ticket ships no job that deletes them; the number is documentation.
- A2. Deletion anonymizes in place; it never deletes a row that a retained record references. After anonymization no retained row contains name, email, country, IP, card brand/last4, or free text written by the subject.
- A3. Athlete anonymization overwrites: `name = 'Deleted athlete'`, `email = 'deleted-<id>@deleted.invalid'` (frees the real address), `password_hash` = hash of 32 random bytes, `country = null`, `country_public = false`, `ban_reason = null`, `stripe_connect_requirements_due = null`, `is_adult`/`tos_*` kept (consent evidence, no identity), sets `anonymized_at`. Stripe ids retained (A9). Floor prices deleted. Refresh/verification/reset tokens deleted.
- A4. Bidder anonymization overwrites: `email = 'deleted-<id>@deleted.invalid'`, `card_brand`, `card_last4`, `default_payment_method_id = null` (trigger bumps `token_version`; also bumped explicitly), sets `anonymized_at`. `stripe_customer_id` retained (A9). Recovery tokens deleted.
- A5. Files: at anonymization the athlete's bib/KYC documents (`race_entries.verification_document_key`), result proof photos and sponsorship proof media are deleted from storage and the key columns set to null (review status and timestamps kept). Tradeoff: this removes evidence usable in a late card chargeback. Because deletion is blocked until every auction is terminal and paid out, we accept that; alternative in D2.
- A6. Free text: `disputes.reason`/`resolution_notes` and `strikes.reason` are retained as part of the financial/trust record under A1 and assumed to hold no subject identity beyond what A2 strips; the plan includes a check of the writers of these fields. `race_entries.bib_number` and `verification_rejection_reason` are nulled (bib is an identifier).
- A7. Deletion is blocked (409 `account_deletion_blocked`, body lists blocker codes) while any of:
  - athlete: `athlete_banned`; `auction_open` (own entry has an auction with status SCHEDULED or OPEN); `auction_unsettled` (CLOSED with outcome in PENDING, AWAITING_PROOF, PROOF_APPROVED, PAYMENT_PENDING, PAYMENT_ACTION_REQUIRED); `payout_pending` (outcome COMPLETED or PROOF_APPROVED with `paid_out_at` null); `dispute_open` (status OPEN or ARBITRATION on own auctions).
  - bidder: `bid_leading` (LEADING bid on SCHEDULED/OPEN auction); `auction_unsettled` (own bid is the leading/winning bid of a CLOSED auction in the unsettled outcomes above); `hold_active` (escrow AUTHORIZED with no later CAPTURED, VOIDED or REFUNDED for the same payment intent); `dispute_open` (raised by the bidder, OPEN or ARBITRATION).
  - Banned athletes cannot delete (fraud prevention, GDPR Art. 17(3)(e) and (f)); their record stays until ban is lifted. Open decision D3.
- A8. Retention for data of still-active accounts, documented now, job deferred: bib/KYC documents deleted 90 days after the race date once verification is VERIFIED or REJECTED; rejected documents 30 days after rejection; sponsorship and result proof media 180 days after the auction reaches a terminal outcome (covers the usual 120-day card dispute window plus margin). Metadata rows kept. Until the follow-up job ships, A5 is the only file-deletion path.
- A9. Stripe: deletion makes no Stripe API call. `stripe_connect_account_id` and `stripe_customer_id` are retained on the anonymized rows (needed to reconcile ledger and payouts). Connect closure and customer deletion are a follow-up (6.5). The privacy notice must say card data lives at Stripe.
- A10. Email: the app stores no outbound email content; addresses are not logged (logs carry ids). Delivery provider (Resend) keeps its own logs under its retention; it is listed as a processor in the policy document.
- A11. Timings: confirm-link TTL 24 h; request cooldown 60 s; grace period 14 days (`ACCOUNT_DELETION_GRACE_DAYS`, min 1 for tests); executor runs daily; a scheduled deletion whose blockers reappear is skipped and retried next run (never auto-cancelled), with a warn log.
- A12. Re-use: after anonymization the same email may sign up again as a fresh athlete, or bid again as a fresh bidder. Banned athletes cannot (A7).
- A13. Export contains only data about the requester: no password hash, token hashes, other parties' emails or names (athlete export shows bidders only as bid amounts and times, and omits dispute reasons and resolution notes because they are written by other parties; it also omits the Stripe Connect account id, exposing only the Connect readiness flags; bidder export shows athlete public display name, which is already public). Bib/KYC documents and proofs appear as 15-minute signed URLs. Export stays available during the grace period and is refused after anonymization (the session is dead anyway).
- A14. Export format: single JSON document, `schemaVersion: 1`, ISO-8601 UTC timestamps, money as integer cents plus `currency`, `Content-Disposition: attachment`, `Cache-Control: no-store`.

## Data inventory

| Data | Table.column | Personal? |
|---|---|---|
| Athlete identity | athletes: name, email, country, password_hash, is_adult, tos_*, ban_reason | yes |
| Athlete Stripe | athletes.stripe_connect_* | yes (linked identifiers), also payout record |
| Bidder identity | bidders: email, card_brand, card_last4, default_payment_method_id, stripe_customer_id | yes |
| Bib/KYC | race_entries: bib_number, verification_document_key (S3), rejection reason | yes |
| Result proof | race_results: proof_photo_key (S3), proof_url, finish time | yes |
| Sponsorship proof | sponsorship_proofs: media_key (S3) | yes (athlete body/photo/video) |
| Auth tokens | refresh_tokens, email_verification_tokens, password_reset_tokens, bidder_recovery_tokens | transient |
| Money | auctions (commission, fee, transfer id), bids, escrow_transactions | financial record |
| Disputes | disputes.reason, resolution_notes, raised_by (bidder id) | yes, free text |
| Trust | strikes.reason, athletes.strike_count | yes |
| Audit | staff_action_logs (targetType/targetId/detail) | references only |
| Webhooks | stripe_webhook_events | no (ids) |

## Processors

| Processor | Purpose | Data |
|---|---|---|
| Stripe | Card payments, escrow holds, Connect payouts | Card data, customer and Connect account records (kept at Stripe, see A9) |
| Resend | Transactional email delivery | Recipient address and message metadata under Resend's own retention (A10) |
| S3-compatible storage provider | Private bucket for bib/KYC documents, result proofs, sponsorship proofs | Uploaded files, deleted at anonymization (A5) |
| Railway | Hosting of API, web and PostgreSQL | All application data |

## Not yet implemented

- F1: retention sweep jobs for bib/KYC documents and proof media of active accounts (A8).
- F2: closing the Stripe customer and Connect account on deletion (A9).
- F3: purge of used or expired deletion-request rows and orphaned storage objects.
- F4: athlete `tokensValidAfter`, closing the 15-minute access-token window after deletion (D5).

Until F1 ships, A5 (deletion at anonymization) is the only automated file-deletion path. No job deletes the financial records in A1.

## Operating the deletion feature

Account deletion ships in a later slice of HYR-98; this section describes how it is operated once enabled.

Environment:

| Variable | Default | Meaning |
|---|---|---|
| `ACCOUNT_DELETION_ENABLED` | `false` | Turns the daily executor on. Enable in deployed environments only. |
| `ACCOUNT_DELETION_GRACE_DAYS` | `14` | Days between confirmation and anonymization. Minimum 1. |
| `ACCOUNT_DELETION_TOKEN_TTL_SECONDS` | `86400` | Lifetime of the emailed confirmation link. Minimum 60. |

Inspecting requests: query `athlete_deletion_requests` or `bidder_deletion_requests`. A row is pending confirmation when `confirmed_at` is null and `token_expires_at` is in the future, scheduled when `scheduled_for` is set and neither `cancelled_at` nor `executed_at` is, and finished once `executed_at` is set.

Manual cancel (keeps the audit row):

```sql
UPDATE athlete_deletion_requests SET cancelled_at = now()
WHERE athlete_id = '<athlete id>' AND cancelled_at IS NULL AND executed_at IS NULL;
```

Use `bidder_deletion_requests` and `bidder_id` for bidders.

Repeated `blocked` skips: the executor never cancels a scheduled deletion whose blockers reappeared (A11); it logs a warning and retries on the next daily run. Look up the subject's open auctions, unpaid payouts, open disputes and active holds, resolve them, and the next run proceeds. If a subject asks to stop, cancel manually as above.

## Data export

`GET /athletes/me/export` (bearer token) and `GET /bidders/me/export` (`X-Bidder-Token`) return a JSON attachment with `Cache-Control: no-store`, throttled to 3 requests per minute. Format: A14. Scope: A13.

# HYR-62: Email-verified bidder token reissue for lost tokens - Design Spec

Status: DRAFT 2026-12-12. Decisions marked "recommended" await user confirmation (section 9). Linear: HYR-62 (branch `hyr-62`, based on `origin/main`).
Plan: `docs/plans/2026-12-12-hyr-62-bidder-token-recovery.md`.
Builds on: HYR-59 (`BidderTokenService`, `token_version`, Q15 version trigger), HYR-64 (card-proof reissue, `POST /bidders/tokens`, upgrade-only), HYR-68 (`Notifier` port, at-most-once), HYR-75 (emailed link precedent, `/pay/<token>`), athlete email verification (opaque hashed single-use token precedent, `EmailVerificationTokenDb`).
Unblocks: public launch of guest bidding (HYR-64 section 11: "HYR-62 still needed for guests who lose the tab or whose token expires").

## 1. Problem

A guest identifies by email only. `POST /bidders/setup-intents` upserts the bidder by email and, once a card is saved, demands `X-Bidder-Token` with the current `ver`. HYR-64 only reissues right after a card save, from the tab that still holds the setup-intent client secret. A guest who changes device, clears storage, or whose 24 h token expires has no proof left and is locked out of an email that already has a saved card. Bids (HYR-11) reject the same way.

Recovery proof chosen by the ticket: control of the mailbox. Send a magic link; on click, issue a bidder token.

## 2. Context (verified on main)

- `BidderTokenService.issue(id, tokenVersion)` signs HS256, `aud hyrox-bidder`, TTL `BIDDER_TOKEN_TTL_SECONDS` (24 h). `verify` + `assertCurrent` compare `ver` for equality on setup and bids.
- `bidders.token_version` is bumped by the `bidders_bump_token_version` trigger whenever `default_payment_method_id` changes, and by explicit `increment` in `SyncPaymentMethodUsecaseDb.saveFirstCard`. An explicit `increment` with an unchanged payment method is left alone by the trigger, so a plain `token_version + 1` update is a valid revocation.
- `POST /bidders/tokens` (HYR-64) is upgrade-only: the presented `ver` must be lower than the row's. A freshly recovered token (current `ver`) cannot be fed back into it, and does not need to be.
- `Notifier.send(OutboundMessage)`; `OutboundMessage = { kind, to, subject, text, idempotencyKey }`. `MAIL_PROVIDER` selects Resend or the logging adapter. Logging adapter redacts `/pay/<token>` in production only.
- `WEB_BASE_URL` is a required env (no trailing slash). `PAYMENT_RECOVERY_BASE_URL` is optional and specific to settlement.
- Athlete email verification is the closest precedent: random 32 bytes base64url, sha256 hash stored (`EmailVerificationToken`), `issueToken` supersedes earlier unused rows, 60 s resend cooldown, always `verification_pending` regardless of the email, atomic consume in one transaction.
- Web: `createBidderTokenStore(sessionStorage)` (per tab), `GuestCardCapture` has a terminal `token_required` phase with the message "use that device", `/dev/card` is the only mounted bidder page, there is no bid form yet.

## 3. Threat model

| Party | Has | Outcome wanted |
|---|---|---|
| Real owner, lost token | mailbox | gets a working token |
| Squatter who typed the owner's email, no card of their own | nothing useful | gets nothing (link goes to the owner) |
| Squatter holding an older token for the same bidder | old token | token dies when the owner recovers (version bump) |
| Anyone who guesses the email of a carded bidder | email | learns nothing: same response, no mail difference visible |
| Mail scanner / link previewer (Outlook SafeLinks, Gmail) | the link | must not consume it |
| Someone who reads a log or Referer header | link | link already used, or expired in 15 min |
| Attacker who controls the mailbox | link | gets the bidder identity. Same as email = identity today; accepted (section 8) |

## 4. Approaches considered

| Option | Summary | Verdict |
|---|---|---|
| A (recommended) | Opaque random token, sha256 hash in a new table, single-use, 15 min TTL, atomic consume + `token_version` bump, then `BidderTokenService.issue`. | Matches the athlete precedent, revocable, single-use, no new secret. Costs one table. |
| B | Stateless JWT link (HYR-75 style, `aud hyrox-bidder-recovery`, `sub` bidder, short `exp`). | No table, but not single-use: a link read from a log or Referer stays valid until `exp`. For a path that yields a card-charging identity, single-use is worth one table. |
| C | Six-digit code instead of link. | Needs a code-entry UI anyway and an attempt counter. No gain over a link. |
| D | Reuse HYR-64 (accept a seti id/secret from an email). | Not applicable: the guest no longer holds the secret. |

## 5. Decisions

| # | Question | Decision | Why / alternative |
|---|---|---|---|
| D1 | Token form | Opaque `randomBytes(32)` base64url, stored as sha256 hex (`BidderRecoveryTokenHash` brand). | Option B rejected above. Raw token never stored or logged. |
| D2 | Link TTL | 15 min, env `BIDDER_RECOVERY_TTL_SECONDS` (default 900, min 60). | Login-class link; athlete's 24 h is for account activation, not authentication. Longer window = longer exposure in mailboxes. |
| D3 | Single use | Yes. Consume with `updateMany WHERE token_hash AND used_at IS NULL AND expires_at > now`, `count === 1`. A new request supersedes earlier unused tokens of that bidder (marks them used). | Same pattern as `EmailVerificationTokenDb`. Superseding means only the newest email works. |
| D4 | Old tokens on redeem | Redeem bumps `bidders.token_version` by one in the same transaction as the consume, and the new token carries the bumped version. | Kills every previously issued token (stolen device, squatter token with the current version). Cost: the owner's other devices must recover again. Alternative: no bump, issue at the current version; leaves a lost device's token valid up to 24 h. Not recommended: "lost token" often means "lost device". |
| D5 | Enumeration | `POST /bidders/recovery-requests` always answers `202 { status: 'recovery_pending' }` for any syntactically valid email: unknown email, bidder without a card, cooldown hit, hourly cap hit, mail failure. Only a bidder with a saved card gets an email. | A bidder without a card needs no recovery (`setup-intents` works without a token), so no mail. Invalid email shape stays `400 validation_failed` (reveals nothing about any bidder). |
| D6 | Timing side channel | The email send is detached from the request: the usecase persists the token, starts `notifier.send(...)` without awaiting, and logs a rejection at `warn`. | Removes the Resend round trip (the main timing difference between "sent" and "skipped") from the response. A DB write remains on the carded path; accepted, bounded by the throttle. Alternative: await like the athlete resend (simpler, leaks timing). |
| D7 | Rate limits | Per IP: request 5/min, redeem 10/min (`@Throttle`). Per bidder, silent: 60 s cooldown since the newest token, and at most 5 tokens per rolling hour. | IP throttle is in-memory per instance, so a per-bidder cap in the DB is what actually stops mailbox flooding of a victim. Both checks answer 202 (D5). |
| D8 | Link target | `${WEB_BASE_URL}/bidder/recover?token=<raw>`. Not `PAYMENT_RECOVERY_BASE_URL`. | `WEB_BASE_URL` is required and validated; the payment variable is optional and means "settlement recovery enabled". Mixing them would couple two features. |
| D9 | Scanner safety | GET of the web page never consumes. The page shows a "Sign in on this device" button; only the click POSTs the token. | Link previewers fetch URLs (and some run JS). Auto-POST on load would burn the link. One extra click is the cost. |
| D10 | Referer / history | Page sets `<meta name="referrer" content="no-referrer">` and, after the POST, `history.replaceState` to strip the query. No third-party scripts on the route. | Keeps the raw token out of Referer and browser history. |
| D11 | Redeem route | `POST /bidders/recovery-redemptions`, body `{ token }`, no `X-Bidder-Token`. `201 { bidderToken, bidderTokenExpiresAt }`, `Cache-Control: no-store`. Same response mapper as HYR-64. | Resource-style, same shape so the token store is reused. |
| D12 | Redeem errors | One code for unknown, used, expired and superseded: `401 bidder_recovery_link_invalid`. DTO shape errors `400 validation_failed`. `429`. | A single code reveals nothing. Distinct from `bidder_token_required` so the web page can offer "request a new link" instead of the "use your other device" message. |
| D13 | Message | New kind `bidder_recovery_link`, `idempotencyKey = bidder-recovery:<tokenRowId>`, subject "Your HYROX bidding sign-in link". Text: link, "expires in 15 minutes", "ignore if it was not you". No card or amount details. Logging adapter redacts `/bidder/recover?token=...` in production. | At-most-once like every notification (HYR-68). A lost mail is fixed by requesting again. |
| D14 | Layout | Two usecases in `src/bidders/usecases/`: `request-bidder-recovery/` and `redeem-bidder-recovery/`, each with its own `*.usecase.db.ts` (the only Prisma importer). Shared `BidderRecoveryTokenService` (create, hash) and `BidderRecoveryConfig` in `src/bidders/`. | Two operations with different actors/guards; the usecase rule applies. `BidderService` gets two one-line delegates. |
| D15 | `BidderTokenService` | Unchanged; the redeem usecase calls `issue(bidderId, bumpedVersion)`. | Same reasoning as HYR-64 D13. |
| D16 | Web | Required. (a) `GuestCardCapture` `token_required` phase offers "Email me a sign-in link" using the email already typed. (b) New route `/bidder/recover` with a panel (button, redeeming, done, invalid with "request a new link"). | Without (a) nobody can start recovery; without (b) the link goes nowhere. |

## 6. Design

### 6.1 Data

New table `bidder_recovery_tokens` (Prisma model `BidderRecoveryToken`): `id` cuid, `bidder_id` FK to `bidders` (`onDelete: Cascade`), `token_hash` unique, `expires_at`, `used_at` nullable, `created_at`; `@@index([bidderId, createdAt])`. No change to `bidders`.

### 6.2 Request usecase

```
execute({ email: string }): Promise<void>
  normalized = normalizeEmail(email)
  bidder = db.findByEmail(normalized)
  bidder === null or defaultPaymentMethodId == null  -> return (debug log, no email in log)
  latest = db.findLatestCreatedAt(id)                 -> within 60 s: return
  recent = db.countCreatedSince(id, now - 1 h)        -> >= 5: return
  created = tokens.create()                           // { token, hash }
  row = db.issueToken({ bidderId, hash, expiresAt, now })   // supersedes unused rows, same transaction
  void notifier.send(recoveryLinkMessage(...)).catch(warn)   // detached (D6)
```

The controller always returns `{ status: 'recovery_pending' }`; any unexpected throw (DB down) still surfaces as 500, which is a state change an attacker cannot steer by email choice.

### 6.3 Redeem usecase

```
execute({ token: string }): Promise<{ bidderToken, bidderTokenExpiresAt }>
  hash = tokens.hash(token)
  consumed = db.consumeAndBumpVersion(hash, now)      // one transaction: mark used, increment token_version, return { bidderId, tokenVersion }
  consumed === null                                   -> 401 bidder_recovery_link_invalid (warn, no token in log)
  issued = bidderTokens.issue(consumed.bidderId, consumed.tokenVersion)
  info log "Recovered bidder <id> at version <v>"
  return { bidderToken: issued.token, bidderTokenExpiresAt: issued.expiresAt }
```

If `issue` throws after the transaction committed, the link is spent and the user requests a new one (rare; acceptable, no compensating write).

### 6.4 HTTP

`BidderController`: `POST recovery-requests` (`@HttpCode(202)`, `@Throttle`, `no-store`, `RequestBidderRecoveryDto { email }` reusing the email validators of `CreateSetupIntentDto`), `POST recovery-redemptions` (`@Throttle`, `no-store`, `RedeemBidderRecoveryDto { token }`: `@IsString @Length(43, 43) @Matches(/^[A-Za-z0-9_-]+$/)`; a base64url of 32 bytes is exactly 43 chars).

### 6.5 Web

- `bidder-api.ts`: `requestRecovery(email)` and `redeemRecovery(token)` (no bidder header).
- `bidder-errors.ts`: `bidder_recovery_link_invalid`.
- `GuestCardCapture.svelte`: in `token_required`, a secondary "Email me a sign-in link" button calls `requestRecovery(email)`; new phase `recovery_requested` with fixed copy "If this email has a saved card, a sign-in link is on its way. It expires in 15 minutes." (same text whatever the email).
- `web/src/routes/bidder/recover/+page.svelte` + `lib/bidder/BidderRecoverPanel.svelte`: reads `token` from the query; button POSTs; on success `tokenStore.set(...)`, strips the query, shows "You are signed in on this device." ; on `bidder_recovery_link_invalid` shows "This link has expired or was already used" plus a link back to the card page to request a new one.
- Note: the token store is per tab (`sessionStorage`). The link opens a new tab, which receives the token; the tab that requested the link does not. Acceptable now (no bid form); revisit with the bid form (follow-up F2).

## 7. Testing

- Brand `bidder-recovery-token-hash.spec.ts`; `BidderRecoveryTokenService.spec.ts` (43-char base64url, hash is sha256 hex, deterministic, distinct tokens).
- Request usecase unit (nested `describe('when ...')`): unknown email, no card, cooldown, hourly cap -> nothing issued or sent; carded bidder -> token issued with TTL, message built with link + idempotency key, send called; notifier rejection -> logged, no throw; token never in logs. DB spec: query shapes, supersede in a transaction.
- Redeem usecase unit: unknown/used/expired -> 401 single code; success -> issue called with the bumped version. DB spec: `count !== 1` -> null.
- Integration (throwaway Postgres, real db classes, real token service): request then redeem end to end; second redeem of the same token -> 401; expired -> 401; a second request supersedes the first link; redeem bumps the version and an old token fails `assertCurrent`; HYR-64 reissue with the old token still behaves; concurrent redeem of one link -> exactly one winner.
- Message spec; logging adapter spec (production redacts `/bidder/recover?token=`).
- Controller specs: 202 identical body for known/unknown; 11th redeem -> 429; bad shapes -> 400.
- Web: api specs, errors spec, `GuestCardCapture.spec.ts` (recovery request from `token_required`, fixed copy), `BidderRecoverPanel.spec.ts` (no POST before click, success stores token and strips query, invalid link state).

## 8. Accepted risks and known gaps

- Mailbox compromise yields the bidder identity and thus the ability to bid against the saved card. Same trust as "email = identity" today; holds and the card owner's bank limit exposure. Not mitigated here.
- Squatter-first card: if a squatter saved the first card (HYR-59 accepted risk), the real owner can recover into that bidder but cannot replace the card (`saveFirstCard` is first-write-wins). Needs a card replacement/removal flow: own ticket (F1), not absorbed here.
- The IP throttle is per instance, so the per-bidder DB caps (D7) carry the flooding defence.
- A detached send is lost if the process dies between the commit and the send (at-most-once). The guest requests again after 60 s.
- Expired and used rows accumulate until a cleanup job exists (F3).

## 9. Open questions for the user (recommendation in brackets)

1. Link form: opaque single-use token in a table vs stateless JWT [opaque + table].
2. TTL [15 min].
3. Bump `token_version` on redeem, logging out the owner's other devices [yes].
4. Detached email send to blunt the timing channel [yes; alternative: await like athlete resend].
5. Per-bidder cooldown 60 s and 5 per hour [yes].
6. Web is in scope (request button + `/bidder/recover` page), API-only is not shippable [yes].
7. Link base `WEB_BASE_URL`, not `PAYMENT_RECOVERY_BASE_URL` [yes].
8. Confirm card replacement is out of scope and becomes F1 [yes].

## 10. Size and split

Estimated ~1_400 changed lines with tests (excluding spec and plan). Over the ~800 cap; one actor (public guest bidder) but two layers (backend, web). Split:

| Slice | Layer | Content | Est. lines | Depends on |
|---|---|---|---|---|
| docs | docs | spec + plan | n/a | none |
| S1 | schema / contract | Prisma model + migration, hash brand, token service, config + env, notification kind + message + redaction, `.env.example` | ~260 | none |
| S2 | backend | request usecase + db + module, DTO, route, service delegate, unit + int specs | ~380 | S1 |
| S3 | backend | redeem usecase + db + module, DTO, route, service delegate, unit + int specs | ~330 | S1 (parallel to S2) |
| S4 | web | `requestRecovery`, `GuestCardCapture` affordance, copy, specs | ~200 | S2 contract |
| S5 | web | `redeemRecovery`, `/bidder/recover` page + panel, specs | ~230 | S3 contract |

S2 and S3 share only S1 and the controller file (small merge conflict on `bidder.controller.ts` and `bidder.service.ts`; merge one, rebase the other). S4 and S5 touch different files.

## 11. Follow-ups (own tickets)

- F1: card replacement / removal for a recovered bidder (squatter-first card).
- F2: return destination after recovery and cross-tab token handoff, with the bid form (HYR-11 web).
- F3: cleanup job for expired and used `bidder_recovery_tokens`.
- F4: provider-grade email template (HTML) once Resend is live; plain text for now.
- F5: shared (Redis) throttling for multi-instance; the DB caps cover recovery until then.

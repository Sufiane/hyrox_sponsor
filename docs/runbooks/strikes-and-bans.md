# Strikes and bans (HYR-17)

Spec: `docs/specs/2026-12-13-hyr-17-strike-system-design.md`. Plan: `docs/plans/2026-12-13-hyr-17-strike-system-plan.md`.

## 1. What counts as a strike

Strikes are athlete-only. A bidder who fails to pay is never struck.

| Trigger | Reason code | Counts |
|---|---|---|
| No acceptable proof by the (possibly extended) deadline, auction moves to `FORFEITED_FEE` | `proof_missed_deadline` | yes |
| Dispute resolved `REFUND` by staff | `dispute_refunded` | yes |
| Dispute resolved `UPHOLD`, or raised but unresolved | none | no |
| Proof `REJECTED` by staff | none | no, only the later expiry counts |
| Bidder payment failure, `NO_SALE`, SCA recovery failure | none | no |

At most one strike exists per auction (unique index on `strikes.triggering_auction_id`). A strike is written in the same transaction as the outcome change that caused it, so both commit or neither does.

## 2. Threshold and ban

- Threshold: 3 active strikes (`STRIKE_BAN_THRESHOLD` in `src/trust/strike-policy.ts`). It is a code constant, not env config. Changing it is a policy change that goes through review.
- Active strike: `excluded_from_count` is null or false. Strikes never expire with age.
- At the threshold, in the same transaction as the third strike: `athletes.is_banned = true`, `banned_at = now()`, `ban_reason = 'strike_limit'`, and every unrevoked refresh token is revoked.
- Strikes keep being recorded after a ban. The ban is set once, on the transition.
- A banned athlete keeps their data. Nothing is deleted.

### Ban notice email

After the transaction commits, the athlete gets one `athlete_banned` email stating the strike count and that appeals go to support. The idempotency key is `<athleteId>:athlete_banned:<banned_at epoch ms>`.

The send is failure-isolated. If the mail provider fails, the ban stands and the log shows one of:

```
Athlete <id> ban notification skipped: <ErrorClass>
```

The email is not retried. Search for that line after an incident and tell the athlete by hand. With `MAIL_PROVIDER` not set to `resend`, the message goes to the logging adapter only and no email is delivered.

## 3. Pre-deploy check (migration `20261213090000_add_strike_ban_fields`)

The migration backfills `athletes.strike_count` from existing strike rows and bans every athlete already at 3 or more (`ban_reason = 'strike_limit'`, `banned_at = now()`). No email is sent for these bans. Run this before deploying and note the number:

```sql
SELECT athlete_id, count(*)
FROM strikes
WHERE excluded_from_count IS NOT TRUE
GROUP BY 1
HAVING count(*) >= 3;
```

Zero rows is expected. Any row will be banned by the deploy and will not be told. Contact those athletes by hand.

## 4. Inspect an athlete

```sql
SELECT id, email, strike_count, is_banned, banned_at, ban_reason
FROM athletes WHERE id = '<athlete id>';

SELECT id, reason, triggering_auction_id, created_at, excluded_from_count, reversed_at, reversed_by
FROM strikes WHERE athlete_id = '<athlete id>' ORDER BY created_at;
```

Staff API (staff access token, no roles):

- `GET /staff/athletes/:athleteId/strikes` returns the strikes plus `activeCount`, `isBanned`, `bannedAt`, `banReason`.
- `POST /staff/strikes/:strikeId/reverse` returns 204. Errors: `strike_not_found` (404), `strike_already_reversed` (409).

## 5. Reverse a strike

Reversal sets `excluded_from_count = true`, `reversed_at` and `reversed_by` (the staff id) and keeps the row. It then recounts and rewrites `strike_count`. It never touches money or auction state.

The ban lifts automatically only when all of these hold:

- the athlete is banned,
- `ban_reason = 'strike_limit'`,
- the new active count is below 3.

Lifting clears `is_banned`, `banned_at` and `ban_reason`. Revoked refresh tokens stay revoked, so the athlete signs in again. No email is sent on a lift. Tell the athlete by hand.

A ban with any other `ban_reason`, or a null reason, is never lifted by a reversal.

## 6. Manual ban

There is no endpoint. Set it by hand, always with a reason that is not `strike_limit`:

```sql
BEGIN;
UPDATE athletes
SET is_banned = true, banned_at = now(), ban_reason = 'manual: <short reason>'
WHERE id = '<athlete id>';
UPDATE refresh_tokens SET revoked_at = now() WHERE athlete_id = '<athlete id>' AND revoked_at IS NULL;
COMMIT;
```

A manual ban is never lifted automatically. To lift it, run the reverse update by hand. No email is sent for a manual ban or its removal.

## 7. Known gaps (spec D5)

These are recorded as follow-up tickets, not fixed here.

- Access tokens stay valid until they expire, because `JwtAuthGuard` does not re-read `is_banned`. Refresh is blocked, so exposure is bounded by `JWT_ACCESS_TTL_SECONDS`.
- Auctions a banned athlete already has in `OPEN` or `AWAITING_PROOF` continue through close and settlement. `submit-proof` refuses banned athletes, so those auctions run to expiry and refund the bidder less the processing fee. That is unfair to the bidder. Staff may want to handle them by hand until the follow-up ships (void or fully refund a banned athlete's in-flight auctions).

## 8. Pre-deploy check (migration `20261213100000_drop_trust_score_schema`, HYR-18)

The migration drops the unused `trust_score_events` table and the `athletes.trust_score` column. It is destructive and not reversible for data. Nothing in the code reads either. Run both queries before deploying; each must return 0:

```sql
SELECT count(*) FROM trust_score_events;
SELECT count(*) FROM athletes WHERE trust_score <> 50;
```

The migration itself aborts with `trust_score_events not empty` if the table has any row, so a non-zero first count blocks the deploy rather than losing data. A non-zero second count is not guarded: investigate before deploying.

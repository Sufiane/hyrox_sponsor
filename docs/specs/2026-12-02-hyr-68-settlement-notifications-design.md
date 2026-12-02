# HYR-68: Notify winner and athlete of payment success and failure - Design Spec

Status: draft, decisions marked "recommended" await user confirmation (section 9).

## 1. Problem

HYR-12 settles closed auctions (`SettleAuctionsUsecase`). Nobody hears about the result:

- `PAYMENT_FAILED`: the winning bidder and the athlete are not told (HYR-12 spec section 8).
- Captured payment (`AWAITING_PROOF`): the bidder gets no receipt and the athlete gets no "start proof" notice.

## 2. Scope

In: a notifier port, a logging adapter, message templates for four messages (winner and athlete, success and failure), a hook in the settle usecase that fires after the outcome is durably committed.

Out (own tickets):

- A real email provider (Resend, SES, Cloudflare Email Service). The port is shaped so this is a new adapter plus one provider line in `NotificationsModule`.
- Reliable delivery (outbox, retries, notified-at markers). See Q1.
- Notifications for `NO_SALE`, outbid, proof deadline reminders, anything outside settlement.
- HTML email, localisation, unsubscribe handling.
- Any HTTP endpoint or web change.

## 3. Findings from the code

- Outcomes are committed in two db methods in `settle-auctions.usecase.db.ts`: `markPaid` (CAPTURED row + `PAYMENT_PENDING -> AWAITING_PROOF`, sets `proofDeadlineAt`) and `markPaymentFailed` (optional FAILED row + `PAYMENT_PENDING -> PAYMENT_FAILED`). Both run in one transaction and return `moved: boolean` from a compare-and-set on `outcome = PAYMENT_PENDING`.
- The usecase already branches on `moved` (`settle()` and `reportFailMove()`). `moved === true` is the single point where "this writer committed the outcome".
- Outcome never re-enters `PAYMENT_PENDING`, so `moved === true` happens at most once per auction. A lease re-run after a crash either sees `PAYMENT_PENDING` (nothing committed, nothing to notify) or does not see the auction at all. Duplicate sends cannot happen from the lease logic.
- The reverse gap: process dies after the transaction commits and before the send. That notification is lost. This is at-most-once delivery.
- Recipients: winning bidder email is `Bidder.email` (guest checkout, unique, normalized via `normalizeEmail`, not verified). Athlete email and name are `Athlete.email` / `Athlete.name`, reached by `Auction -> RaceEntry -> Athlete`. Race name and timezone come from `RaceEntry -> Race`.
- No mail, notification or template code exists in `src`. Config has no mail variables.
- `lint:arch` forbids ORM imports in `*.service.ts` / `*.usecase.ts`. Any new db read goes into `SettleAuctionsUsecaseDb`.
- `processInBatches` settles sequentially and `AuctionSchedulerTask` skips a tick while the previous one runs, so a slow send delays every later settlement in the tick (not the lease, which is cleared on commit).

## 4. Design

### 4.1 Port

`src/notifications/notifier.ts`:

```ts
export type NotificationKind =
  | 'settlement_paid_bidder'
  | 'settlement_paid_athlete'
  | 'settlement_failed_bidder'
  | 'settlement_failed_athlete';

export type OutboundMessage = {
  kind: NotificationKind;
  to: NormalizedEmail;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export abstract class Notifier {
  abstract send(message: OutboundMessage): Promise<void>;
}
```

Abstract class as DI token, same pattern as `StripeGateway`. Transport-level (one email), not domain-level: a real adapter maps `OutboundMessage` to a provider call and nothing else. `idempotencyKey` is `<auctionId>:<kind>`; the logging adapter prints it, a real adapter passes it to the provider, and a future outbox uses it as a unique key. Plain text only.

### 4.2 Logging adapter

`LoggingNotifierAdapter` (`src/notifications/logging-notifier.adapter.ts`), provided in `NotificationsModule` as `{ provide: Notifier, useClass: LoggingNotifierAdapter }`.

- `log` level: `Notification <kind> to <masked email> key <idempotencyKey>`.
- `debug` level: subject and body, so templates can be read in dev without a provider.
- Address masked as first character + `***@domain`. Full address is never logged.

### 4.3 Templates

`settlement-messages.ts` in `usecases/settle-auctions/`: pure function `settlementMessages(outcome, context): OutboundMessage[]`. Returns two messages. No I/O, no Nest. Tested by direct calls.

Copy is placeholder pending review (same stance as HYR-23 ToS copy). Variables: `{zone}` human label ("left pec"), `{athlete}`, `{race}`, `{raceDate}` (race timezone), `{deadline}` (race timezone), `{amount}` (`$50.00`).

Decisions embedded in the copy:

- No decline code or Stripe reason in any message (decline detail is for logs and support, and codes like `stolen_card` should not be echoed).
- Athlete never sees the bidder email or any bidder identity.
- Athlete messages carry no amount: the gross bid is not what the athlete receives (commission and fees land in HYR-14). Recommended, see Q5.
- Failure messages state that no payment was taken and that no action is needed. They do not invite a retry, because S3 makes `PAYMENT_FAILED` terminal and there is no retry path yet.

Paid, bidder:

> Subject: Payment received: {zone} sponsorship at {race}
>
> We received your payment of {amount} for the {zone} sponsorship spot with {athlete} at {race} on {raceDate}.
>
> {athlete} will carry your logo at the race and must submit proof by {deadline}.
>
> Reference: {auctionId}

Paid, athlete:

> Subject: You have a sponsor: {zone} at {race}
>
> A sponsor has paid for your {zone} spot at {race} on {raceDate}.
>
> Next step: carry the sponsor's logo in the race and submit your proof by {deadline}.
>
> Reference: {auctionId}

Failed, bidder:

> Subject: Payment failed: {zone} sponsorship at {race}
>
> You won the {zone} sponsorship spot with {athlete} at {race}, but we could not collect the payment of {amount}. No payment was taken, and the spot has not been awarded to you.
>
> No action is needed.
>
> Reference: {auctionId}

Failed, athlete:

> Subject: Sponsorship spot not sold: {zone} at {race}
>
> The winning bid for your {zone} spot at {race} could not be paid, so this spot is not sponsored for this race. You do not need to do anything.
>
> Reference: {auctionId}

### 4.4 Hook point and failure isolation

New `SettlementNotifier` (`usecases/settle-auctions/settlement-notifier.ts`, injectable, depends on `SettleAuctionsUsecaseDb` and `Notifier`):

```ts
notify(auctionId: AuctionId, outcome: 'paid' | 'payment_failed'): Promise<void>  // never rejects
```

1. `db.loadNotificationContext(auctionId)`. Null (no WON bid) means no one is notified, a `warn` is logged.
2. `settlementMessages(outcome, context)`.
3. Each message sent in its own try/catch, so a bidder failure does not stop the athlete message.
4. Every failure is logged at `warn` with auctionId, kind and the error class name. Not the error message (provider errors can echo the address).

The usecase calls it only when the commit CAS returned `moved === true`, after the transaction has returned:

- `settle()`: after `markPaid` returns true, `await this.notifier.notify(auctionId, 'paid')`, then `return 'paid'`.
- `fail()`: after `markPaymentFailed` returns true, `await this.notifier.notify(auctionId, 'payment_failed')`.

Because `notify` never rejects, a notification error cannot reach `settleOne`'s catch, cannot count as `deferred`, and cannot affect the committed outcome (the transaction is already finished; there is nothing to roll back). The context is read after commit, so `proofDeadlineAt` is the persisted value.

Totals (`SettleTotals`) and `LifecycleTickResult` are unchanged. Notification failures are visible in logs only.

### 4.5 Data

New `SettleAuctionsUsecaseDb.loadNotificationContext(auctionId): Promise<NotificationContext | null>`. Single query: auction zone and `proofDeadlineAt`, race name and timezone, `raceEntry.raceDate`, athlete name and email, the `WON` bid amount and its bidder email. Emails pass through `normalizeEmail` at the db boundary. No schema change, no migration.

```ts
export type NotificationContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  raceTimezone: string;
  raceDate: Date;
  proofDeadlineAt: Date | null;
  amountCents: Cents;
  athlete: { name: string; email: NormalizedEmail };
  bidderEmail: NormalizedEmail;
};
```

Separate query rather than widening `loadSettlement`: the settlement path (capture, hold release) stays untouched, and a failure to load notification data is isolated by the notifier's try/catch instead of deferring the settlement.

### 4.6 PII

- Emails: never logged in full; masked in the logging adapter; not in error logs (class name only).
- Athlete name and race details only appear in message bodies, which are logged at `debug` only.
- Existing settle logs carry ids only; the new code keeps that.
- Bidder email is unverified guest input. A receipt to a mistyped or hostile address leaks the athlete name, race and amount. Low severity, noted in Q6.

### 4.7 Module wiring

`NotificationsModule` provides and exports `Notifier`. `SettleAuctionsModule` imports it and provides `SettlementNotifier`. Swapping providers later changes only `NotificationsModule`.

## 5. Approaches considered

| Option | For | Against |
|---|---|---|
| A (recommended): post-commit call, at-most-once, no marker | No schema change, no new infra, correct and simple for a logging adapter, duplicate-free by construction | A crash between commit and send loses the notification |
| B: notified-at column plus a sweeper | At-least-once | Migration; one column cannot cover 2 recipients x 2 outcomes; old `AWAITING_PROOF` rows would be swept and spammed (HYR-12 S7: no data migration); sweeper races the inline send |
| C: outbox table written inside `markPaid`/`markPaymentFailed` transaction, drained by a worker | Exactly the reliable shape, unique `(auctionId, kind)` | Migration, worker, drain loop, retry policy: a ticket of its own, premature while the only adapter logs |

Recommendation: A now. Do C in the real-provider ticket. `idempotencyKey` is in the port today so C needs no port change.

## 6. Error handling summary

| Situation | Behavior |
|---|---|
| Notifier throws | Logged `warn`, other recipient still sent, settlement result unchanged |
| Context load throws or returns null | Logged `warn`, no messages, settlement result unchanged |
| Lost CAS (`moved === false`) | No notification (another writer owns it) |
| Auction has no WON bid | Existing error log stays, no notification |
| Crash after commit before send | Notification lost (accepted, Q1) |
| Slow provider | Delays later settlements in the tick (Q3, for the provider ticket) |

## 7. Testing

- Templates: unit, per outcome and recipient. Assert subject, key facts present, and negative checks (athlete messages contain no bidder email and no `$`; failure messages contain no decline code).
- Logging adapter: unit with a spied `Logger`; assert masked address at `log`, no address anywhere in any call, body only at `debug`.
- `SettlementNotifier`: unit with mocked db and `Notifier`; one send fails, other still sent; db throws, resolves; null context, nothing sent.
- Db: unit for `loadNotificationContext` mapping (mocked Prisma) plus integration against Postgres.
- Usecase: unit that notify is called once with `paid` / `payment_failed` only when the CAS moved, and not for `already_settled` and not for deferred (thrown) paths.
- Integration (`close-then-settle.int.spec.ts`): paid and declined flows send the expected kinds; a throwing `Notifier` leaves outcome `AWAITING_PROOF`.

## 8. Size and split

Estimated about 800 lines including tests, which sits at the cap. Proposed three stacked slices (backend only, no web). Detail in the plan.

## 9. Open questions

- Q1. Delivery guarantee: accept at-most-once (option A) until the real provider ticket, or add an outbox now? Recommended: A.
- Q2. Is the placeholder copy acceptable to ship while only the logging adapter exists (nobody reads it), with copy review gated on the real-provider ticket? Recommended: yes.
- Q3. Should `send` have a timeout in the usecase so a slow future provider cannot stall the tick? Recommended: not now (logging adapter is instant); make it a requirement of the provider ticket.
- Q4. Should failures to notify show up in `SettleTotals` / tick log line? Recommended: no, logs only.
- Q5. Should the athlete message show an amount? Recommended: no (commission unknown until HYR-14).
- Q6. Bidder email is unverified. Accept sending a receipt with athlete name and race to it? Recommended: yes, bidder entered it at checkout and the content is low sensitivity.
- Q7. Log bodies at `debug` in the logging adapter, or never? Recommended: debug, because otherwise templates are invisible in dev, and bodies carry no email address.
- Q8. Is the zone label wording right (`ASS` shown as "glutes")? Needs product call.
- Q9. Currency is hard-coded USD for formatting (floor prices are whole dollars per HYR-27). Confirm.

## 10. Follow-ups (own tickets)

1. Real email provider adapter, config (`MAIL_*` env), bounce handling, copy review, HTML.
2. Outbox / at-least-once delivery, send timeout (Q1, Q3).
3. Bidder notifications for `NO_SALE`, outbid, proof received and proof deadline reminders.
4. Alerting on repeated notify failures (pairs with HYR-25).

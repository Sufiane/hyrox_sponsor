import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { athleteId, auctionId, bidderId, bidId } from '../../common/ids';
import { normalizeEmail } from '../../common/email';
import { cents } from '../../common/money';
import {
  stripeConnectAccountId,
  stripeCustomerId,
  stripeDisputeId,
  stripePaymentMethodId,
  type StripeConnectAccountId,
  type StripeCustomerId,
  type StripeDisputeId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
} from '../../common/stripe-ids';
import type { EnvironmentVariables } from '../../config/env.validation';
import { STRIPE_API_VERSION } from '../stripe-api-version';
import { StripeAdapter } from '../stripe.adapter';
import { assertSmokeSafe } from './smoke-guard';
import { exitCodeFor, formatResult, formatSummary, type SmokeResult } from './smoke-report';

const SMOKE_TAG = 'hyr-24';
const HOLD_CENTS = cents(1000);
const PAYOUT_CENTS = cents(700);
const COMMISSION_CENTS = cents(300);
const DISPUTE_POLL_ATTEMPTS = 10;
const DISPUTE_POLL_DELAY_MS = 3000;
const LIST_PAGES_MAX = 5;
const LIST_WINDOW_MS = 300_000;

type Outcome = { status: SmokeResult['status']; note: string | null };

type Context = {
  adapter: StripeAdapter;
  client: Stripe;
  runId: string;
  cleanups: Array<() => Promise<unknown>>;
  accountId: StripeConnectAccountId | null;
  holdId: StripePaymentIntentId | null;
  disputeId: StripeDisputeId | null;
};

type Check = { claim: string; run: (context: Context) => Promise<Outcome> };

function pass(note: string | null): Outcome {
  return { status: 'PASS', note };
}

function fail(note: string): Outcome {
  return { status: 'FAIL', note };
}

function skip(note: string): Outcome {
  return { status: 'SKIP', note };
}

function sleep(millis: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, millis));
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function newCustomer(context: Context): Promise<StripeCustomerId> {
  const customer = await context.client.customers.create({
    email: normalizeEmail(`smoke+${context.runId}@example.com`),
    metadata: { smoke: SMOKE_TAG },
  });

  context.cleanups.push(() => context.client.customers.del(customer.id));

  return stripeCustomerId(customer.id);
}

async function attachCard(
  context: Context,
  customerId: StripeCustomerId,
  token: string,
): Promise<StripePaymentMethodId> {
  const method = await context.client.paymentMethods.attach(token, { customer: customerId });

  return stripePaymentMethodId(method.id);
}

async function tagIntent(context: Context, intentId: StripePaymentIntentId): Promise<void> {
  await context.client.paymentIntents.update(intentId, { metadata: { smoke: SMOKE_TAG } });
  context.cleanups.push(() => context.client.paymentIntents.cancel(intentId));
}

async function chargeToken(
  context: Context,
  token: string,
): Promise<{ customerId: StripeCustomerId; charge: Awaited<ReturnType<StripeAdapter['chargeSavedCard']>> }> {
  const customerId = await newCustomer(context);
  const paymentMethodId = await attachCard(context, customerId, token);
  const charge = await context.adapter.chargeSavedCard({
    customerId,
    paymentMethodId,
    amountCents: HOLD_CENTS,
    auctionId: auctionId(`smoke-auction-${context.runId}`),
    bidId: bidId(`smoke-bid-${randomUUID().slice(0, 8)}`),
    bidderId: bidderId(`smoke-bidder-${context.runId}`),
  });

  return { customerId, charge };
}

async function checkExpressAccount(context: Context): Promise<Outcome> {
  const snapshot = await context.adapter.createExpressAccount({
    athleteId: athleteId(`smoke-athlete-${context.runId}`),
    email: normalizeEmail(`smoke+${context.runId}@example.com`),
  });

  context.accountId = snapshot.id;
  context.cleanups.push(() => context.client.accounts.del(snapshot.id));
  await context.client.accounts.update(snapshot.id, { metadata: { smoke: SMOKE_TAG } });

  const account = await context.client.accounts.retrieve(snapshot.id);
  const interval = account.settings?.payouts?.schedule?.interval;
  const transfers = account.capabilities?.transfers;
  const note = `payout_schedule=${interval ?? 'unset'} transfers_capability=${transfers ?? 'absent'} transfers_active=${snapshot.transfersActive}`;

  return interval === 'daily' && transfers !== undefined ? pass(note) : fail(note);
}

async function checkHoldListed(context: Context): Promise<Outcome> {
  const customerId = await newCustomer(context);
  const paymentMethodId = await attachCard(context, customerId, 'pm_card_visa');
  const hold = await context.adapter.authorizeHold({
    customerId,
    paymentMethodId,
    amountCents: HOLD_CENTS,
    auctionId: auctionId(`smoke-auction-${context.runId}`),
    bidderId: bidderId(`smoke-bidder-${context.runId}`),
    attemptId: `smoke-${context.runId}`,
  });

  if (hold.outcome !== 'authorized') {
    return fail(`hold outcome ${hold.outcome}`);
  }

  context.holdId = hold.paymentIntentId;
  await tagIntent(context, hold.paymentIntentId);

  const now = Date.now();
  let after: StripePaymentIntentId | null = null;
  let listed = false;

  for (let page = 0; page < LIST_PAGES_MAX && !listed; page += 1) {
    const result = await context.adapter.listIntents({
      createdAfter: new Date(now - LIST_WINDOW_MS),
      createdBefore: new Date(now + LIST_WINDOW_MS),
      after,
    });

    listed = result.intents.some((intent) => intent.id === hold.paymentIntentId);
    after = result.nextCursor;

    if (after === null) {
      break;
    }
  }

  const note = `listed=${listed} capture_before=${hold.captureBefore?.toISOString() ?? 'null'}`;

  return listed && hold.captureBefore !== null ? pass(note) : fail(note);
}

async function checkCancelIdempotent(context: Context): Promise<Outcome> {
  if (context.holdId === null) {
    return skip('no hold from check 2');
  }

  await context.adapter.cancelHold(context.holdId);
  await context.adapter.cancelHold(context.holdId);

  return pass('second cancel on a canceled intent did not throw');
}

async function checkDisputeOpen(context: Context): Promise<Outcome> {
  const { charge } = await chargeToken(context, 'pm_card_createDispute');

  if (charge.outcome !== 'charged') {
    return fail(`dispute-card charge outcome ${charge.outcome}`);
  }

  await context.client.paymentIntents.update(charge.paymentIntentId, { metadata: { smoke: SMOKE_TAG } });

  for (let attempt = 0; attempt < DISPUTE_POLL_ATTEMPTS; attempt += 1) {
    const snapshot = await context.adapter.retrieveIntent(charge.paymentIntentId, { withDispute: true });

    if (snapshot.dispute !== null) {
      const raw = await context.client.disputes.list({ payment_intent: charge.paymentIntentId, limit: 1 });
      const rawDispute = raw.data[0];

      if (rawDispute === undefined) {
        return fail('adapter saw a dispute but disputes.list returned none');
      }

      context.disputeId = stripeDisputeId(rawDispute.id);

      const viaPort = await context.adapter.retrieveDispute(context.disputeId);
      const note = `disputed=${snapshot.disputed} intent_dispute=${snapshot.dispute} port_status=${viaPort.status} raw_status=${rawDispute.status}`;

      return snapshot.dispute === 'open' && viaPort.status === 'open' ? pass(note) : fail(note);
    }

    await sleep(DISPUTE_POLL_DELAY_MS);
  }

  return fail(
    'no dispute appeared within the poll window; disputes.list may have rejected the filter or Stripe was slow',
  );
}

async function checkDisputeWon(context: Context): Promise<Outcome> {
  if (context.disputeId === null) {
    return skip('no dispute from check 4');
  }

  try {
    await context.client.disputes.update(context.disputeId, {
      evidence: { uncategorized_text: 'winning_evidence' },
      submit: true,
    });
  } catch (error) {
    return skip(`evidence submission rejected, flow unverified: ${describeError(error)}`);
  }

  for (let attempt = 0; attempt < DISPUTE_POLL_ATTEMPTS; attempt += 1) {
    const dispute = await context.adapter.retrieveDispute(context.disputeId);

    if (dispute.status === 'won') {
      return pass('winning_evidence mapped to won');
    }

    await sleep(DISPUTE_POLL_DELAY_MS);
  }

  return skip('dispute did not reach won in the poll window, winning_evidence flow unverified');
}

async function checkAuthenticationRequired(context: Context): Promise<Outcome> {
  const { charge } = await chargeToken(context, 'pm_card_authenticationRequired');

  if (charge.outcome !== 'authentication_required') {
    return fail(`off-session charge outcome ${charge.outcome}`);
  }

  await tagIntent(context, charge.paymentIntentId).catch(() => undefined);

  const recovery = await context.adapter.retrieveRecoveryIntent(charge.paymentIntentId);
  const note = `recovery_status=${recovery.status} has_payment_method=${recovery.paymentMethodId !== null}`;

  return recovery.status === 'confirmable' ? pass(note) : fail(note);
}

async function checkTransferNeedsCapability(context: Context): Promise<Outcome> {
  if (context.accountId === null) {
    return skip('no account from check 1');
  }

  const { charge } = await chargeToken(context, 'pm_card_visa');

  if (charge.outcome !== 'charged') {
    return fail(`funding charge outcome ${charge.outcome}`);
  }

  const transfer = await context.adapter.createTransfer({
    auctionId: auctionId(`smoke-auction-${context.runId}`),
    bidId: bidId(`smoke-bid-${context.runId}`),
    athleteId: athleteId(`smoke-athlete-${context.runId}`),
    paymentIntentId: charge.paymentIntentId,
    destinationAccountId: stripeConnectAccountId(context.accountId),
    grossAmountCents: HOLD_CENTS,
    commissionCents: COMMISSION_CENTS,
    payoutCents: PAYOUT_CENTS,
  });

  return transfer.outcome === 'destination_not_ready'
    ? pass(`unready Express account refused: ${transfer.reason}`)
    : fail(`transfer to an unonboarded account returned ${transfer.outcome}`);
}

async function checkWebhookSignature(context: Context, secrets: WebhookSecrets): Promise<Outcome> {
  const payload = JSON.stringify({
    id: 'evt_smoke',
    object: 'event',
    type: 'smoke.ping',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    api_version: STRIPE_API_VERSION,
    pending_webhooks: 0,
    request: null,
    data: { object: {} },
  });
  const header = context.client.webhooks.generateTestHeaderString({ payload, secret: secrets.platform });
  const accepted = context.adapter.constructWebhookEvent(Buffer.from(payload), header, 'platform');
  const tampered = Buffer.from(payload.replace('smoke.ping', 'smoke.pong'));
  const rejectsTampered = rejects(() => context.adapter.constructWebhookEvent(tampered, header, 'platform'));
  const rejectsWrongChannel = rejects(() =>
    context.adapter.constructWebhookEvent(Buffer.from(payload), header, 'connect'),
  );
  const note = `livemode=${accepted.livemode} api_version=${accepted.apiVersion} tampered_rejected=${rejectsTampered} wrong_channel_rejected=${rejectsWrongChannel}`;

  return rejectsTampered && rejectsWrongChannel && accepted.livemode === false ? pass(note) : fail(note);
}

type WebhookSecrets = { platform: string; connect: string };

function rejects(run: () => unknown): boolean {
  try {
    run();
  } catch {
    return true;
  }

  return false;
}

function buildChecks(secrets: WebhookSecrets): readonly Check[] {
  return [
    {
      claim:
        'Express account creation accepted at the pinned API version, payout schedule reads back daily, transfers capability requested (HYR-56)',
      run: checkExpressAccount,
    },
    {
      claim: 'manual-capture hold appears in listIntents immediately and carries captureBefore (HYR-71)',
      run: checkHoldListed,
    },
    { claim: 'cancelHold on an already canceled intent is idempotent', run: checkCancelIdempotent },
    {
      claim: 'disputes.list accepts payment_intent and a card-created dispute maps to open (HYR-24 S2/S3)',
      run: checkDisputeOpen,
    },
    { claim: 'a won dispute maps to won ([unverified] winning_evidence test flow)', run: checkDisputeWon },
    {
      claim: 'off-session authentication_required intent stays reusable for recovery (HYR-70 spike)',
      run: checkAuthenticationRequired,
    },
    {
      claim: 'transfer to an account without active transfers capability maps to destination_not_ready',
      run: checkTransferNeedsCapability,
    },
    {
      claim: 'constructWebhookEvent rejects a tampered body and a wrong-channel signature',
      run: (context: Context): Promise<Outcome> => checkWebhookSignature(context, secrets),
    },
  ];
}

async function runCleanups(context: Context): Promise<void> {
  for (const cleanup of context.cleanups.reverse()) {
    await cleanup().catch((error: unknown) => {
      process.stdout.write(`cleanup skipped: ${describeError(error)}\n`);
    });
  }
}

async function main(): Promise<number> {
  const key = assertSmokeSafe(process.env);
  const runId = randomUUID().slice(0, 8);
  const secrets: WebhookSecrets = {
    platform: `whsec_smoke_platform_${runId}`,
    connect: `whsec_smoke_connect_${runId}`,
  };

  // ConfigService prefers process.env over inline values, so overwrite any operator-supplied copies.
  process.env.STRIPE_SECRET_KEY = key;
  process.env.STRIPE_PLATFORM_WEBHOOK_SECRET = secrets.platform;
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = secrets.connect;
  process.env.STRIPE_CONNECT_RETURN_URL = 'https://example.com/smoke/return';
  process.env.STRIPE_CONNECT_REFRESH_URL = 'https://example.com/smoke/refresh';

  const context: Context = {
    adapter: new StripeAdapter(new ConfigService<EnvironmentVariables, true>()),
    client: new Stripe(key, { apiVersion: STRIPE_API_VERSION }),
    runId,
    cleanups: [],
    accountId: null,
    holdId: null,
    disputeId: null,
  };
  const results: SmokeResult[] = [];

  process.stdout.write(`stripe smoke run ${runId} api_version=${STRIPE_API_VERSION}\n`);

  for (const [index, check] of buildChecks(secrets).entries()) {
    const outcome = await check.run(context).catch((error: unknown) => fail(describeError(error)));
    const result: SmokeResult = { id: index + 1, claim: check.claim, ...outcome };

    results.push(result);
    process.stdout.write(`${formatResult(result)}\n`);
  }

  await runCleanups(context);
  process.stdout.write(`${formatSummary(results)}\n`);

  return exitCodeFor(results);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`stripe smoke refused or crashed: ${describeError(error)}\n`);
    process.exitCode = 1;
  },
);

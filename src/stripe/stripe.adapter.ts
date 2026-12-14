import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { InvalidValueError, type DomainError } from '../common/domain-error';
import { auctionId as toAuctionId, bidderId, bidId, type AuctionId, type BidId } from '../common/ids';
import { cents, type Cents } from '../common/money';
import {
  stripeConnectAccountId,
  stripeCustomerId,
  stripeDisputeId,
  stripePaymentIntentId,
  stripePaymentMethodId,
  stripeSetupIntentId,
  stripeTransferId,
  type StripeConnectAccountId,
  type StripeCustomerId,
  type StripeDisputeId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
  type StripeSetupIntentId,
  type StripeTransferId,
} from '../common/stripe-ids';
import type { EnvironmentVariables } from '../config/env.validation';
import {
  StripeIdempotencyConflictError,
  StripeMisconfiguredError,
  StripeRejectedError,
  StripeUnavailableError,
} from '../common/stripe-errors';
import {
  SETUP_INTENT_STATUSES,
  StripeGateway,
  type AuthorizeHoldInput,
  type CardCharge,
  type ChargeSavedCardInput,
  type ConnectAccountSnapshot,
  type DisputeSnapshot,
  type DisputeStatus,
  type CreateCustomerInput,
  type CreateExpressAccountInput,
  type CreateRefundInput,
  type CreateTransferInput,
  type HoldAuthorization,
  type HoldCapture,
  type IntentOrigin,
  type IntentPage,
  type IntentSnapshot,
  type RetrieveIntentOptions,
  type IntentStatus,
  type ListIntentsInput,
  type OnboardingLink,
  type PaymentMethodSnapshot,
  type RecoveryIntent,
  type RefundOutcome,
  type RefundPaymentIntentInput,
  type RecoveryIntentStatus,
  type SetupIntentHandle,
  type SetupIntentSnapshot,
  type SetupIntentStatus,
  type StripeEvent,
  type TransferCreation,
  type WebhookChannel,
} from './stripe-gateway';
import { STRIPE_API_VERSION } from './stripe-api-version';

export const PAYOUT_SCHEDULE = { interval: 'daily' } as const;

const MILLIS_PER_SECOND = 1000;
const MAX_NETWORK_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 20_000;
const MISCONFIGURED_ERROR_TYPES: ReadonlySet<string> = new Set(['StripeAuthenticationError', 'StripePermissionError']);
const KNOWN_SETUP_INTENT_STATUSES: ReadonlySet<string> = new Set(SETUP_INTENT_STATUSES);
const IDEMPOTENCY_ERROR_TYPE = 'StripeIdempotencyError';
const REJECTED_ERROR_TYPES: ReadonlySet<string> = new Set(['StripeCardError', 'StripeInvalidRequestError']);
const HOLD_CURRENCY = 'usd';
const UNUSABLE_PAYMENT_METHOD_PARAMS: ReadonlySet<string> = new Set(['payment_method']);
const EXPIRED_CAPTURE_CODE = 'charge_expired_for_capture';
const UNCAPTURABLE_HOLD_CODES: ReadonlySet<string> = new Set(['payment_intent_unexpected_state', EXPIRED_CAPTURE_CODE]);
const RECOVERY_INTENT_STATUSES: ReadonlyMap<string, RecoveryIntentStatus> = new Map([
  ['succeeded', 'succeeded'],
  ['processing', 'processing'],
  ['canceled', 'canceled'],
  ['requires_payment_method', 'confirmable'],
  ['requires_action', 'confirmable'],
  ['requires_confirmation', 'confirmable'],
]);
const AUTHENTICATION_REQUIRED = 'authentication_required';
const CLOSE_CHARGE_PURPOSE = 'auction_close_charge';
const INTENT_PAGE_SIZE = 100;
const INTENT_STATUSES: ReadonlyMap<string, IntentStatus> = new Map([
  ['succeeded', 'succeeded'],
  ['processing', 'processing'],
  ['requires_capture', 'requires_capture'],
  ['canceled', 'canceled'],
  ['requires_action', 'requires_action'],
  ['requires_payment_method', 'requires_payment_method'],
]);
const DISPUTE_STATUSES: ReadonlyMap<string, DisputeStatus> = new Map([
  ['needs_response', 'open'],
  ['under_review', 'open'],
  ['warning_needs_response', 'open'],
  ['warning_under_review', 'open'],
  ['won', 'won'],
  ['lost', 'lost'],
]);
const DISPUTE_LIST_LIMIT = 10;
const DISPUTE_SEVERITY: readonly DisputeStatus[] = ['open', 'lost', 'other', 'won'];
const TRANSFER_CURRENCY = 'usd';
const DESTINATION_PARAM = 'destination';
const DESTINATION_NOT_READY_CODES: ReadonlySet<string> = new Set([
  'account_invalid',
  'insufficient_capabilities_for_transfer',
  'transfers_not_allowed',
]);
const REFUND_PURPOSE = 'proof_expired_refund';

function isKnownSetupIntentStatus(status: string): status is SetupIntentStatus {
  return KNOWN_SETUP_INTENT_STATUSES.has(status);
}

function secondsToDate(epochSeconds: number): Date {
  return new Date(epochSeconds * MILLIS_PER_SECOND);
}

function toEpochSeconds(date: Date): number {
  return Math.floor(date.getTime() / MILLIS_PER_SECOND);
}

function intentOrigin(intent: Stripe.PaymentIntent): IntentOrigin {
  const metadata = intent.metadata ?? {};
  let origin: IntentOrigin = { kind: 'unknown' };

  try {
    if (metadata.purpose === CLOSE_CHARGE_PURPOSE) {
      origin = {
        kind: 'close_charge',
        auctionId: toAuctionId(metadata.auctionId ?? ''),
        bidId: bidId(metadata.bidId ?? ''),
        bidderId: bidderId(metadata.bidderId ?? ''),
      };
    } else if (metadata.attemptId !== undefined && intent.capture_method === 'manual') {
      origin = {
        kind: 'bid_hold',
        auctionId: toAuctionId(metadata.auctionId ?? ''),
        bidderId: bidderId(metadata.bidderId ?? ''),
      };
    }
  } catch {
    origin = { kind: 'unknown' };
  }

  return origin;
}

@Injectable()
export class StripeAdapter implements StripeGateway {
  private readonly logger = new Logger(StripeAdapter.name);
  private readonly client: Stripe;
  private readonly webhookSecrets: Record<WebhookChannel, string>;
  private readonly returnUrl: string;
  private readonly refreshUrl: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.client = new Stripe(config.get('STRIPE_SECRET_KEY', { infer: true }), {
      apiVersion: STRIPE_API_VERSION,
      maxNetworkRetries: MAX_NETWORK_RETRIES,
      timeout: REQUEST_TIMEOUT_MS,
    });
    this.webhookSecrets = {
      platform: config.get('STRIPE_PLATFORM_WEBHOOK_SECRET', { infer: true }),
      connect: config.get('STRIPE_CONNECT_WEBHOOK_SECRET', { infer: true }),
    };
    this.returnUrl = config.get('STRIPE_CONNECT_RETURN_URL', { infer: true });
    this.refreshUrl = config.get('STRIPE_CONNECT_REFRESH_URL', { infer: true });
  }

  async createExpressAccount(input: CreateExpressAccountInput): Promise<ConnectAccountSnapshot> {
    const account = await this.call('createExpressAccount', () =>
      this.client.accounts.create(
        {
          type: 'express',
          country: 'US',
          email: input.email,
          business_type: 'individual',
          capabilities: { transfers: { requested: true } },
          settings: { payouts: { schedule: PAYOUT_SCHEDULE } },
          metadata: { athleteId: input.athleteId },
        },
        { idempotencyKey: `connect-account:${input.athleteId}` },
      ),
    );

    return this.toSnapshot(account);
  }

  async createOnboardingLink(accountId: StripeConnectAccountId): Promise<OnboardingLink> {
    const link = await this.call('createOnboardingLink', () =>
      this.client.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        return_url: this.returnUrl,
        refresh_url: this.refreshUrl,
      }),
    );

    return { url: link.url, expiresAt: secondsToDate(link.expires_at) };
  }

  async retrieveAccount(accountId: StripeConnectAccountId): Promise<ConnectAccountSnapshot> {
    const account = await this.call('retrieveAccount', () => this.client.accounts.retrieve(accountId));

    return this.toSnapshot(account);
  }

  async createCustomer(input: CreateCustomerInput): Promise<StripeCustomerId> {
    const customer = await this.call('createCustomer', () =>
      this.client.customers.create(
        { email: input.email, metadata: { bidderId: input.bidderId } },
        { idempotencyKey: `bidder-customer:${input.bidderId}` },
      ),
    );

    return this.brandReturnedId('customer', customer.id, stripeCustomerId);
  }

  async createSetupIntent(customerId: StripeCustomerId): Promise<SetupIntentHandle> {
    const intent = await this.call('createSetupIntent', () =>
      this.client.setupIntents.create({
        customer: customerId,
        usage: 'off_session',
        allowed_payment_method_types: ['card'],
      }),
    );

    if (intent.client_secret == null) {
      this.logger.error(`Stripe setup intent ${intent.id} has no client secret`);

      throw new StripeUnavailableError();
    }

    return {
      id: this.brandReturnedId('setup intent', intent.id, stripeSetupIntentId),
      clientSecret: intent.client_secret,
    };
  }

  async retrieveSetupIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot> {
    const intent = await this.call('retrieveSetupIntent', () => this.client.setupIntents.retrieve(setupIntentId));

    if (intent.client_secret == null) {
      this.logger.error(`Stripe setup intent ${intent.id} has no client secret`);

      throw new StripeUnavailableError();
    }

    if (!isKnownSetupIntentStatus(intent.status)) {
      this.logger.error(`Stripe setup intent ${intent.id} has an unknown status ${intent.status}`);

      throw new StripeUnavailableError();
    }

    const rawCustomerId = typeof intent.customer === 'string' ? intent.customer : (intent.customer?.id ?? null);
    const rawPaymentMethodId =
      typeof intent.payment_method === 'string' ? intent.payment_method : (intent.payment_method?.id ?? null);

    return {
      id: this.brandReturnedId('setup intent', intent.id, stripeSetupIntentId),
      clientSecret: intent.client_secret,
      status: intent.status,
      customerId: rawCustomerId == null ? null : this.brandReturnedId('customer', rawCustomerId, stripeCustomerId),
      paymentMethodId:
        rawPaymentMethodId == null
          ? null
          : this.brandReturnedId('payment method', rawPaymentMethodId, stripePaymentMethodId),
      paymentMethodTypes: intent.payment_method_types,
    };
  }

  async retrievePaymentMethod(paymentMethodId: StripePaymentMethodId): Promise<PaymentMethodSnapshot> {
    const method = await this.call('retrievePaymentMethod', () => this.client.paymentMethods.retrieve(paymentMethodId));

    if (method.card == null) {
      this.logger.error(`Stripe payment method ${method.id} is not a card (${method.type})`);

      throw new StripeUnavailableError();
    }

    const rawCustomerId = typeof method.customer === 'string' ? method.customer : (method.customer?.id ?? null);

    return {
      id: this.brandReturnedId('payment method', method.id, stripePaymentMethodId),
      customerId: rawCustomerId == null ? null : this.brandReturnedId('customer', rawCustomerId, stripeCustomerId),
      brand: method.card.brand,
      last4: method.card.last4,
      expMonth: method.card.exp_month,
      expYear: method.card.exp_year,
    };
  }

  async authorizeHold(input: AuthorizeHoldInput): Promise<HoldAuthorization> {
    let intent: Stripe.PaymentIntent;

    try {
      intent = await this.client.paymentIntents.create(
        {
          amount: input.amountCents,
          currency: HOLD_CURRENCY,
          customer: input.customerId,
          payment_method: input.paymentMethodId,
          allowed_payment_method_types: ['card'],
          capture_method: 'manual',
          confirm: true,
          off_session: true,
          expand: ['latest_charge'],
          metadata: { auctionId: input.auctionId, bidderId: input.bidderId, attemptId: input.attemptId },
        },
        { idempotencyKey: `bid-hold:${input.attemptId}` },
      );
    } catch (error) {
      return this.holdRefusal(error);
    }

    return this.toHoldAuthorization(intent);
  }

  async cancelHold(paymentIntentId: StripePaymentIntentId): Promise<void> {
    const failure = await this.client.paymentIntents.cancel(paymentIntentId).then(
      () => null,
      (error: unknown) => error,
    );

    if (failure === null) {
      return;
    }

    if (this.errorField(failure, 'code') !== 'payment_intent_unexpected_state') {
      throw this.toDomainError('cancelHold', failure);
    }

    const intent = await this.call('retrievePaymentIntent', () => this.client.paymentIntents.retrieve(paymentIntentId));

    if (intent.status !== 'canceled') {
      this.logger.error(`Stripe hold ${paymentIntentId} cannot be canceled from status ${intent.status}`);

      throw new StripeUnavailableError();
    }
  }

  async captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture> {
    let intent: Stripe.PaymentIntent;

    try {
      intent = await this.client.paymentIntents.capture(
        paymentIntentId,
        { amount_to_capture: amountCents },
        { idempotencyKey: `close-capture:${paymentIntentId}` },
      );
    } catch (error) {
      return this.captureRefusal(paymentIntentId, error);
    }

    if (intent.status !== 'succeeded') {
      this.logger.error(`Stripe capture of ${paymentIntentId} returned status ${intent.status}`);

      throw new StripeUnavailableError();
    }

    return { outcome: 'captured' };
  }

  async chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge> {
    let intent: Stripe.PaymentIntent;

    try {
      intent = await this.client.paymentIntents.create(
        {
          amount: input.amountCents,
          currency: HOLD_CURRENCY,
          customer: input.customerId,
          payment_method: input.paymentMethodId,
          allowed_payment_method_types: ['card'],
          confirm: true,
          off_session: true,
          metadata: {
            auctionId: input.auctionId,
            bidId: input.bidId,
            bidderId: input.bidderId,
            purpose: CLOSE_CHARGE_PURPOSE,
          },
        },
        { idempotencyKey: `close-charge:${input.bidId}` },
      );
    } catch (error) {
      return this.chargeRefusal(error);
    }

    const paymentIntentId = this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId);

    if (intent.status === 'succeeded') {
      return { outcome: 'charged', paymentIntentId };
    }

    if (intent.status === 'requires_action') {
      this.logger.warn(`Stripe close charge ${paymentIntentId} needs authentication`);

      return { outcome: 'authentication_required', paymentIntentId };
    }

    if (intent.status === 'processing') {
      this.logger.warn(`Stripe close charge ${paymentIntentId} is still processing`);

      return { outcome: 'processing', paymentIntentId };
    }

    this.logger.warn(`Stripe close charge ${paymentIntentId} ended in status ${intent.status}, canceling it`);
    await this.cancelHold(paymentIntentId).catch((error: unknown) => {
      this.logger.error(`Stripe close charge ${paymentIntentId} could not be canceled: ${this.describe(error)}`);
    });

    return { outcome: 'declined', paymentIntentId, reason: intent.status };
  }

  async findCloseCharges(customerId: StripeCustomerId, ofBid: BidId): Promise<IntentSnapshot[]> {
    const found: Stripe.PaymentIntent[] = [];
    let after: string | null = null;

    do {
      const params: Stripe.PaymentIntentListParams = {
        customer: customerId,
        limit: INTENT_PAGE_SIZE,
        expand: ['data.latest_charge'],
        ...(after === null ? {} : { starting_after: after }),
      };
      const page: Stripe.ApiList<Stripe.PaymentIntent> = await this.call('findCloseCharges', () =>
        this.client.paymentIntents.list(params),
      );

      found.push(
        ...page.data.filter(
          (intent) => intent.metadata.purpose === CLOSE_CHARGE_PURPOSE && intent.metadata.bidId === ofBid,
        ),
      );
      after = page.has_more ? (page.data.at(-1)?.id ?? null) : null;
    } while (after !== null);

    return found.map((intent) => this.toIntentSnapshot(intent));
  }

  async listIntents(input: ListIntentsInput): Promise<IntentPage> {
    const params: Stripe.PaymentIntentListParams = {
      created: { gte: toEpochSeconds(input.createdAfter), lte: toEpochSeconds(input.createdBefore) },
      limit: INTENT_PAGE_SIZE,
      expand: ['data.latest_charge'],
      ...(input.after === null ? {} : { starting_after: input.after }),
    };
    const page: Stripe.ApiList<Stripe.PaymentIntent> = await this.call('listIntents', () =>
      this.client.paymentIntents.list(params),
    );
    const intents = page.data.map((intent) => this.toIntentSnapshot(intent));

    return { intents, nextCursor: page.has_more ? (intents.at(-1)?.id ?? null) : null };
  }

  async retrieveIntent(
    paymentIntentId: StripePaymentIntentId,
    options: RetrieveIntentOptions = { withDispute: false },
  ): Promise<IntentSnapshot> {
    const intent = await this.call('retrieveIntent', () =>
      this.client.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }),
    );

    const snapshot = this.toIntentSnapshot(intent);

    if (!options.withDispute || !snapshot.disputed) {
      return snapshot;
    }

    return { ...snapshot, dispute: await this.worstDisputeStatus(paymentIntentId) };
  }

  async retrieveDispute(disputeId: StripeDisputeId): Promise<DisputeSnapshot> {
    const dispute = await this.call('retrieveDispute', () => this.client.disputes.retrieve(disputeId));
    const intent = dispute.payment_intent;
    const rawIntentId = typeof intent === 'string' ? intent : (intent?.id ?? null);
    const dueBy = dispute.evidence_details?.due_by ?? null;

    return {
      id: this.brandReturnedId('dispute', dispute.id, stripeDisputeId),
      paymentIntentId:
        rawIntentId === null ? null : this.brandReturnedId('payment intent', rawIntentId, stripePaymentIntentId),
      amountCents: cents(dispute.amount),
      status: DISPUTE_STATUSES.get(dispute.status) ?? 'other',
      evidenceDueBy: dueBy === null ? null : secondsToDate(dueBy),
      reason: dispute.reason,
    };
  }

  async retrieveRecoveryIntent(paymentIntentId: StripePaymentIntentId): Promise<RecoveryIntent> {
    const intent = await this.call('retrieveRecoveryIntent', () =>
      this.client.paymentIntents.retrieve(paymentIntentId),
    );
    const status = RECOVERY_INTENT_STATUSES.get(intent.status);

    if (status === undefined) {
      this.logger.error(`Stripe payment intent ${intent.id} has unusable status ${intent.status} for recovery`);

      throw new StripeUnavailableError();
    }

    if (intent.client_secret == null) {
      this.logger.error(`Stripe payment intent ${intent.id} has no client secret`);

      throw new StripeUnavailableError();
    }

    const rawPaymentMethodId =
      typeof intent.payment_method === 'string' ? intent.payment_method : (intent.payment_method?.id ?? null);

    return {
      id: this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId),
      status,
      clientSecret: intent.client_secret,
      paymentMethodId:
        rawPaymentMethodId == null
          ? null
          : this.brandReturnedId('payment method', rawPaymentMethodId, stripePaymentMethodId),
    };
  }

  async createTransfer(input: CreateTransferInput): Promise<TransferCreation> {
    const intent = await this.call('createTransfer', () => this.client.paymentIntents.retrieve(input.paymentIntentId));

    if (intent.status !== 'succeeded') {
      this.logger.error(
        `Stripe payment intent ${input.paymentIntentId} for auction ${input.auctionId} has status ${intent.status}`,
      );

      throw new StripeUnavailableError();
    }

    const chargeId =
      typeof intent.latest_charge === 'string' ? intent.latest_charge : (intent.latest_charge?.id ?? null);

    if (chargeId == null) {
      this.logger.error(`Stripe payment intent ${input.paymentIntentId} for auction ${input.auctionId} has no charge`);

      throw new StripeUnavailableError();
    }

    let transfer: Stripe.Transfer;

    try {
      transfer = await this.client.transfers.create(
        {
          amount: input.payoutCents,
          currency: TRANSFER_CURRENCY,
          destination: input.destinationAccountId,
          source_transaction: chargeId,
          transfer_group: `auction:${input.auctionId}`,
          metadata: {
            auctionId: input.auctionId,
            bidId: input.bidId,
            athleteId: input.athleteId,
            grossAmountCents: String(input.grossAmountCents),
            commissionCents: String(input.commissionCents),
          },
        },
        { idempotencyKey: `auction-payout:${input.auctionId}` },
      );
    } catch (error) {
      return this.transferRefusal(input, error);
    }

    return { outcome: 'transferred', transferId: this.brandReturnedId('transfer', transfer.id, stripeTransferId) };
  }

  async createRefund(input: CreateRefundInput): Promise<void> {
    const refund = await this.call('createRefund', () =>
      this.client.refunds.create(
        { payment_intent: input.paymentIntentId, amount: input.amountCents },
        { idempotencyKey: input.idempotencyKey },
      ),
    );

    this.logger.log(`Stripe refund ${refund.id} created for payment intent ${input.paymentIntentId}`);
  }

  async hasRefund(paymentIntentId: StripePaymentIntentId): Promise<boolean> {
    const list = await this.call('hasRefund', () =>
      this.client.refunds.list({ payment_intent: paymentIntentId, limit: 1 }),
    );

    return list.data.length > 0;
  }

  async findTransferForAuction(auctionId: AuctionId): Promise<StripeTransferId | null> {
    const list = await this.call('findTransferForAuction', () =>
      this.client.transfers.list({ transfer_group: `auction:${auctionId}`, limit: 1 }),
    );
    const found = list.data[0];

    if (found === undefined) {
      return null;
    }

    return this.brandReturnedId('transfer', found.id, stripeTransferId);
  }

  async refundPaymentIntent(input: RefundPaymentIntentInput): Promise<RefundOutcome> {
    if (input.attempt > 1) {
      const recovered = await this.call('refundPaymentIntent', () =>
        this.client.refunds.list({ payment_intent: input.paymentIntentId, limit: 1 }),
      );

      if (recovered.data.some((refund) => refund.status === 'succeeded')) {
        return { outcome: 'already_refunded' };
      }
    }

    const refund = await this.call('refundPaymentIntent', () =>
      this.client.refunds.create(
        {
          payment_intent: input.paymentIntentId,
          amount: input.amountCents,
          metadata: { auctionId: input.auctionId, bidId: input.bidId, purpose: REFUND_PURPOSE },
        },
        { idempotencyKey: `trial-refund:${input.paymentIntentId}` },
      ),
    );

    if (refund.status === 'succeeded') {
      return { outcome: 'refunded' };
    }

    const reason = refund.status ?? 'unknown';

    this.logger.warn(`Stripe refund of ${input.paymentIntentId} is not ready (status ${reason})`);

    return { outcome: 'refund_not_ready', reason };
  }

  constructWebhookEvent(rawBody: Buffer, signature: string, channel: WebhookChannel): StripeEvent {
    let event: Stripe.Event;

    try {
      event = this.client.webhooks.constructEvent(rawBody, signature, this.webhookSecrets[channel]);
    } catch (error) {
      this.logger.warn(`Webhook signature verification failed on ${channel}: ${this.describe(error)}`);

      throw new InvalidValueError('stripe_signature_invalid');
    }

    if (channel === 'connect' && event.account == null) {
      this.logger.error(`Connect event ${event.id} (${event.type}) has no account`);

      throw new StripeUnavailableError();
    }

    return {
      id: event.id,
      type: event.type,
      created: secondsToDate(event.created),
      accountId: event.account == null ? null : this.brandReturnedId('account', event.account, stripeConnectAccountId),
      livemode: event.livemode,
      apiVersion: event.api_version,
      data: event.data.object as unknown as Record<string, unknown>,
    };
  }

  private toSnapshot(account: Stripe.Account): ConnectAccountSnapshot {
    return {
      id: this.brandReturnedId('account', account.id, stripeConnectAccountId),
      detailsSubmitted: account.details_submitted ?? false,
      payoutsEnabled: account.payouts_enabled ?? false,
      transfersActive: account.capabilities?.transfers === 'active',
      requirementsDue: account.requirements?.currently_due ?? [],
      disabledReason: account.requirements?.disabled_reason ?? null,
    };
  }

  private toIntentSnapshot(intent: Stripe.PaymentIntent): IntentSnapshot {
    const charge = intent.latest_charge;
    const expanded = charge == null || typeof charge === 'string' ? null : charge;

    return {
      id: this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId),
      status: INTENT_STATUSES.get(intent.status) ?? 'other',
      amountCents: cents(intent.amount),
      refundedCents: cents(expanded?.amount_refunded ?? 0),
      disputed: charge != null && expanded?.disputed !== false,
      dispute: null,
      createdAt: secondsToDate(intent.created),
      origin: intentOrigin(intent),
    };
  }

  private async worstDisputeStatus(paymentIntentId: StripePaymentIntentId): Promise<DisputeStatus | null> {
    const page = await this.call('listDisputes', () =>
      this.client.disputes.list({ payment_intent: paymentIntentId, limit: DISPUTE_LIST_LIMIT }),
    );
    const statuses = page.data.map((dispute) => DISPUTE_STATUSES.get(dispute.status) ?? 'other');

    return DISPUTE_SEVERITY.find((severity) => statuses.includes(severity)) ?? null;
  }

  private brandReturnedId<T>(label: string, raw: string, build: (value: string) => T): T {
    try {
      return build(raw);
    } catch (error) {
      this.logger.error(`Stripe returned a malformed ${label} id: ${this.describe(error)} (${raw})`);

      throw new StripeUnavailableError();
    }
  }

  private async toHoldAuthorization(intent: Stripe.PaymentIntent): Promise<HoldAuthorization> {
    const paymentIntentId = this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId);

    if (intent.status !== 'requires_capture') {
      this.logger.warn(`Stripe hold ${paymentIntentId} ended in status ${intent.status}, canceling it`);
      await this.cancelHold(paymentIntentId).catch((error: unknown) => {
        this.logger.error(
          `Stripe hold ${paymentIntentId} could not be canceled after a decline: ${this.describe(error)}`,
        );
      });

      return { outcome: 'declined', reason: intent.status };
    }

    return { outcome: 'authorized', paymentIntentId, captureBefore: this.captureBefore(intent) };
  }

  private captureBefore(intent: Stripe.PaymentIntent): Date | null {
    const charge = intent.latest_charge;

    if (charge == null || typeof charge === 'string') {
      return null;
    }

    const seconds = charge.payment_method_details?.card?.capture_before;

    return seconds == null ? null : secondsToDate(seconds);
  }

  private holdRefusal(error: unknown): HoldAuthorization {
    const type = this.errorType(error);
    const code = this.errorField(error, 'code');

    if (type === 'StripeCardError') {
      const reason = this.errorField(error, 'decline_code') ?? code ?? 'card_error';

      this.logger.warn(`Stripe declined a hold (${reason}): ${this.describe(error)}`);

      return { outcome: 'declined', reason };
    }

    const param = this.errorField(error, 'param');

    if (type === 'StripeInvalidRequestError' && param != null && UNUSABLE_PAYMENT_METHOD_PARAMS.has(param)) {
      this.logger.warn(`Stripe refused the hold payment method (${code}, ${param}): ${this.describe(error)}`);

      return { outcome: 'payment_method_unusable', reason: code ?? 'invalid_payment_method' };
    }

    throw this.toDomainError('authorizeHold', error);
  }

  private async captureRefusal(paymentIntentId: StripePaymentIntentId, error: unknown): Promise<HoldCapture> {
    const code = this.errorField(error, 'code');

    if (this.errorType(error) === 'StripeCardError') {
      const reason = this.errorField(error, 'decline_code') ?? code ?? 'card_error';

      this.logger.warn(`Stripe refused to capture hold ${paymentIntentId} (${reason}): ${this.describe(error)}`);

      return { outcome: 'hold_unavailable', reason };
    }

    if (code === null || !UNCAPTURABLE_HOLD_CODES.has(code)) {
      throw this.toDomainError('captureHold', error);
    }

    const intent = await this.call('retrievePaymentIntent', () => this.client.paymentIntents.retrieve(paymentIntentId));

    if (intent.status === 'succeeded') {
      return { outcome: 'captured' };
    }

    if (this.isLapsedHold(code, intent.status)) {
      this.logger.warn(`Stripe hold ${paymentIntentId} is no longer capturable (${code}, ${intent.status})`);

      return { outcome: 'hold_unavailable', reason: code };
    }

    this.logger.error(`Stripe hold ${paymentIntentId} cannot be captured from status ${intent.status} (${code})`);

    throw new StripeUnavailableError();
  }

  private transferRefusal(input: CreateTransferInput, error: unknown): TransferCreation {
    const type = this.errorType(error);
    const code = this.errorField(error, 'code');
    const param = this.errorField(error, 'param');

    if (
      type === 'StripeInvalidRequestError' &&
      (param === DESTINATION_PARAM || (code !== null && DESTINATION_NOT_READY_CODES.has(code)))
    ) {
      const reason = code ?? 'destination_not_ready';

      this.logger.warn(
        `Stripe transfer for auction ${input.auctionId} blocked: destination ${input.destinationAccountId} not ready (${reason}): ${this.describe(error)}`,
      );

      return { outcome: 'destination_not_ready', reason };
    }

    throw this.toDomainError('createTransfer', error);
  }

  private isLapsedHold(code: string, status: string): boolean {
    if (status === 'canceled') {
      return true;
    }

    return status === 'requires_capture' && code === EXPIRED_CAPTURE_CODE;
  }

  private chargeRefusal(error: unknown): CardCharge {
    const type = this.errorType(error);
    const code = this.errorField(error, 'code');

    if (type === 'StripeCardError') {
      const reason = this.errorField(error, 'decline_code') ?? code ?? 'card_error';
      const failedIntentId = this.failedIntentId(error);

      if (reason === AUTHENTICATION_REQUIRED && failedIntentId !== null) {
        this.logger.warn(`Stripe close charge ${failedIntentId} needs authentication`);

        return { outcome: 'authentication_required', paymentIntentId: failedIntentId };
      }

      this.logger.warn(`Stripe declined a close charge (${reason}): ${this.describe(error)}`);

      return { outcome: 'declined', paymentIntentId: failedIntentId, reason };
    }

    const param = this.errorField(error, 'param');

    if (type === 'StripeInvalidRequestError' && param != null && UNUSABLE_PAYMENT_METHOD_PARAMS.has(param)) {
      this.logger.warn(`Stripe refused the close charge payment method (${code}, ${param}): ${this.describe(error)}`);

      return { outcome: 'payment_method_unusable', reason: code ?? 'invalid_payment_method' };
    }

    throw this.toDomainError('chargeSavedCard', error);
  }

  private failedIntentId(error: unknown): StripePaymentIntentId | null {
    if (!(error instanceof Error) || !('payment_intent' in error)) {
      return null;
    }

    const intent: unknown = error.payment_intent;

    if (intent == null || typeof intent !== 'object' || !('id' in intent) || typeof intent.id !== 'string') {
      return null;
    }

    try {
      return stripePaymentIntentId(intent.id);
    } catch {
      this.logger.warn(`Stripe close charge error carried a malformed intent id (${intent.id})`);

      return null;
    }
  }

  private async call<T>(operation: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw this.toDomainError(operation, error);
    }
  }

  private toDomainError(operation: string, error: unknown): DomainError {
    this.logger.error(`Stripe ${operation} failed: ${this.describe(error)}`);

    if (MISCONFIGURED_ERROR_TYPES.has(this.errorType(error))) {
      return new StripeMisconfiguredError();
    }

    if (this.errorType(error) === IDEMPOTENCY_ERROR_TYPE) {
      return new StripeIdempotencyConflictError();
    }

    if (REJECTED_ERROR_TYPES.has(this.errorType(error))) {
      return new StripeRejectedError();
    }

    return new StripeUnavailableError();
  }

  private errorField(error: unknown, field: 'code' | 'param' | 'decline_code'): string | null {
    if (!(error instanceof Error) || !(field in error)) {
      return null;
    }

    const value: unknown = (error as unknown as Record<string, unknown>)[field];

    return typeof value === 'string' ? value : null;
  }

  private errorType(error: unknown): string {
    if (error instanceof Error && 'type' in error && typeof error.type === 'string') {
      return error.type;
    }

    return 'unknown';
  }

  private describe(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);

    if (error instanceof Error && 'requestId' in error && typeof error.requestId === 'string') {
      return `${message} (request ${error.requestId})`;
    }

    return message;
  }
}

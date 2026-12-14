import type { AthleteId, AuctionId, BidderId, BidId } from '../common/ids';
import type { NormalizedEmail } from '../common/email';
import type { Cents } from '../common/money';
import type {
  StripeConnectAccountId,
  StripeCustomerId,
  StripeDisputeId,
  StripePaymentIntentId,
  StripePaymentMethodId,
  StripeSetupIntentId,
  StripeTransferId,
} from '../common/stripe-ids';

export type WebhookChannel = 'platform' | 'connect';

export type ConnectAccountSnapshot = {
  id: StripeConnectAccountId;
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
  transfersActive: boolean;
  requirementsDue: readonly string[];
  disabledReason: string | null;
};

export type OnboardingLink = {
  url: string;
  expiresAt: Date;
};

export type StripeEvent = {
  id: string;
  type: string;
  created: Date;
  accountId: StripeConnectAccountId | null;
  livemode: boolean;
  apiVersion: string | null;
  data: Record<string, unknown>;
};

export type CreateExpressAccountInput = {
  athleteId: AthleteId;
  email: NormalizedEmail;
};

export type CreateCustomerInput = {
  bidderId: BidderId;
  email: NormalizedEmail;
};

export type SetupIntentHandle = {
  id: StripeSetupIntentId;
  clientSecret: string;
};

export const SETUP_INTENT_STATUSES = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'processing',
  'canceled',
  'succeeded',
] as const;

export type SetupIntentStatus = (typeof SETUP_INTENT_STATUSES)[number];

export type SetupIntentSnapshot = {
  id: StripeSetupIntentId;
  clientSecret: string;
  status: SetupIntentStatus;
  customerId: StripeCustomerId | null;
  paymentMethodId: StripePaymentMethodId | null;
  paymentMethodTypes: readonly string[];
};

export type PaymentMethodSnapshot = {
  id: StripePaymentMethodId;
  customerId: StripeCustomerId | null;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
};

export type AuthorizeHoldInput = {
  customerId: StripeCustomerId;
  paymentMethodId: StripePaymentMethodId;
  amountCents: Cents;
  auctionId: AuctionId;
  bidderId: BidderId;
  attemptId: string;
};

export type HoldAuthorization =
  | { outcome: 'authorized'; paymentIntentId: StripePaymentIntentId; captureBefore: Date | null }
  | { outcome: 'declined'; reason: string }
  | { outcome: 'payment_method_unusable'; reason: string };

export type HoldCapture = { outcome: 'captured' } | { outcome: 'hold_unavailable'; reason: string };

export type ChargeSavedCardInput = {
  customerId: StripeCustomerId;
  paymentMethodId: StripePaymentMethodId;
  amountCents: Cents;
  auctionId: AuctionId;
  bidId: BidId;
  bidderId: BidderId;
};

export type CardCharge =
  | { outcome: 'charged'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'authentication_required'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'processing'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'declined'; paymentIntentId: StripePaymentIntentId | null; reason: string }
  | { outcome: 'payment_method_unusable'; reason: string };

export type IntentStatus =
  | 'succeeded'
  | 'processing'
  | 'requires_capture'
  | 'canceled'
  | 'requires_action'
  | 'requires_payment_method'
  | 'other';

export type IntentOrigin =
  | { kind: 'bid_hold'; auctionId: AuctionId; bidderId: BidderId }
  | { kind: 'close_charge'; auctionId: AuctionId; bidId: BidId; bidderId: BidderId }
  | { kind: 'unknown' };

export type IntentSnapshot = {
  id: StripePaymentIntentId;
  status: IntentStatus;
  amountCents: Cents;
  refundedCents: Cents;
  disputed: boolean;
  dispute: DisputeStatus | null;
  createdAt: Date;
  origin: IntentOrigin;
};

export type RetrieveIntentOptions = { withDispute: boolean };

export type DisputeStatus = 'open' | 'won' | 'lost' | 'other';

export type DisputeSnapshot = {
  id: StripeDisputeId;
  paymentIntentId: StripePaymentIntentId | null;
  amountCents: Cents;
  status: DisputeStatus;
  evidenceDueBy: Date | null;
  reason: string;
};

export type ListIntentsInput = {
  createdAfter: Date;
  createdBefore: Date;
  after: StripePaymentIntentId | null;
};

export type IntentPage = { intents: IntentSnapshot[]; nextCursor: StripePaymentIntentId | null };

export type RecoveryIntentStatus = 'succeeded' | 'processing' | 'confirmable' | 'canceled';

export type RecoveryIntent = {
  id: StripePaymentIntentId;
  status: RecoveryIntentStatus;
  clientSecret: string;
  paymentMethodId: StripePaymentMethodId | null;
};

export type CreateTransferInput = {
  auctionId: AuctionId;
  bidId: BidId;
  athleteId: AthleteId;
  paymentIntentId: StripePaymentIntentId;
  destinationAccountId: StripeConnectAccountId;
  grossAmountCents: Cents;
  commissionCents: Cents;
  payoutCents: Cents;
};

export type TransferCreation =
  { outcome: 'transferred'; transferId: StripeTransferId } | { outcome: 'destination_not_ready'; reason: string };

export type RefundPaymentIntentInput = {
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  auctionId: AuctionId;
  bidId: BidId;
  attempt: number;
};

export type RefundOutcome =
  { outcome: 'refunded' } | { outcome: 'already_refunded' } | { outcome: 'refund_not_ready'; reason: string };

export type CreateRefundInput = {
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  idempotencyKey: string;
};

export abstract class StripeGateway {
  abstract createExpressAccount(input: CreateExpressAccountInput): Promise<ConnectAccountSnapshot>;
  abstract createOnboardingLink(accountId: StripeConnectAccountId): Promise<OnboardingLink>;
  abstract retrieveAccount(accountId: StripeConnectAccountId): Promise<ConnectAccountSnapshot>;
  abstract createCustomer(input: CreateCustomerInput): Promise<StripeCustomerId>;
  abstract createSetupIntent(customerId: StripeCustomerId): Promise<SetupIntentHandle>;
  abstract retrieveSetupIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot>;
  abstract retrievePaymentMethod(paymentMethodId: StripePaymentMethodId): Promise<PaymentMethodSnapshot>;
  abstract authorizeHold(input: AuthorizeHoldInput): Promise<HoldAuthorization>;
  abstract cancelHold(paymentIntentId: StripePaymentIntentId): Promise<void>;
  abstract captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture>;
  abstract chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge>;
  abstract findCloseCharges(customerId: StripeCustomerId, bidId: BidId): Promise<IntentSnapshot[]>;
  abstract listIntents(input: ListIntentsInput): Promise<IntentPage>;
  abstract retrieveIntent(
    paymentIntentId: StripePaymentIntentId,
    options?: RetrieveIntentOptions,
  ): Promise<IntentSnapshot>;
  abstract retrieveDispute(disputeId: StripeDisputeId): Promise<DisputeSnapshot>;
  abstract retrieveRecoveryIntent(paymentIntentId: StripePaymentIntentId): Promise<RecoveryIntent>;
  abstract createTransfer(input: CreateTransferInput): Promise<TransferCreation>;
  abstract createRefund(input: CreateRefundInput): Promise<void>;
  abstract hasRefund(paymentIntentId: StripePaymentIntentId): Promise<boolean>;
  abstract findTransferForAuction(auctionId: AuctionId): Promise<StripeTransferId | null>;
  abstract refundPaymentIntent(input: RefundPaymentIntentInput): Promise<RefundOutcome>;
  abstract constructWebhookEvent(rawBody: Buffer, signature: string, channel: WebhookChannel): StripeEvent;
}

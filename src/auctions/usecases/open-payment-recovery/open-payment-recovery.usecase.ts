import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, GoneError } from '../../../common/domain-error';
import type { AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { StripePaymentIntentId, StripePaymentMethodId } from '../../../common/stripe-ids';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import { OpenPaymentRecoveryUsecaseDb, type RecoverySessionRecord } from './open-payment-recovery.usecase.db';

export type PaymentRecoverySession = {
  amountCents: Cents;
  zone: string;
  raceName: string;
  deadlineAt: Date;
  clientSecret: string;
  paymentMethodId: StripePaymentMethodId;
};

type OpenRecord = RecoverySessionRecord & {
  deadlineAt: Date;
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
};

@Injectable()
export class OpenPaymentRecoveryUsecase {
  private readonly logger = new Logger(OpenPaymentRecoveryUsecase.name);

  constructor(
    private readonly db: OpenPaymentRecoveryUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly tokens: PaymentRecoveryTokenService,
  ) {}

  async execute(rawToken: string, now: Date): Promise<PaymentRecoverySession> {
    const claims = await this.tokens.verify(rawToken);
    const loaded = await this.db.loadForSession(claims.auctionId);
    const record = this.requireOpen(loaded, claims.auctionId, claims.bidId, now);
    const intent = await this.stripe.retrieveRecoveryIntent(record.paymentIntentId);

    if (intent.status === 'succeeded' || intent.status === 'canceled') {
      throw this.closed(claims.auctionId, `intent is ${intent.status}`);
    }

    if (intent.status === 'processing') {
      this.logger.warn(`Auction ${claims.auctionId} recovery intent ${intent.id} is processing`);

      throw new ConflictError('payment_not_confirmable');
    }

    const paymentMethodId = intent.paymentMethodId ?? record.bidderPaymentMethodId;

    if (paymentMethodId === null) {
      this.logger.warn(`Auction ${claims.auctionId} recovery has no payment method to confirm with`);

      throw new ConflictError('payment_not_confirmable');
    }

    this.logger.log(`Opened payment recovery session for auction ${claims.auctionId}`);

    return {
      amountCents: record.amountCents,
      zone: record.zone,
      raceName: record.raceName,
      deadlineAt: record.deadlineAt,
      clientSecret: intent.clientSecret,
      paymentMethodId,
    };
  }

  private requireOpen(
    record: RecoverySessionRecord | null,
    auctionId: AuctionId,
    claimedBidId: BidId,
    now: Date,
  ): OpenRecord {
    if (record === null) {
      throw this.closed(auctionId, 'auction not found');
    }

    if (record.outcome !== 'PAYMENT_ACTION_REQUIRED') {
      throw this.closed(auctionId, `outcome is ${record.outcome}`);
    }

    if (record.wonBidId !== claimedBidId) {
      throw this.closed(auctionId, 'token bid is not the won bid');
    }

    if (record.deadlineAt === null || record.deadlineAt.getTime() <= now.getTime()) {
      throw this.closed(auctionId, 'deadline passed');
    }

    if (record.paymentIntentId === null || record.amountCents === null) {
      throw this.closed(auctionId, 'no recovery intent');
    }

    return record as OpenRecord;
  }

  private closed(auctionId: AuctionId, reason: string): GoneError {
    this.logger.warn(`Auction ${auctionId} payment recovery closed: ${reason}`);

    return new GoneError('recovery_closed');
  }
}

import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId, AthleteId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { StripeConnectAccountId, StripePaymentIntentId, StripeTransferId } from '../../../common/stripe-ids';
import { computeCommission } from '../../commission';
import { processInBatches } from '../../process-in-batches';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { PayoutAuctionsUsecaseDb, type PayoutTarget } from './payout-auctions.usecase.db';
import { PayoutNotifier } from './payout-notifier';

export const PAYOUT_LEASE_MILLIS = 300_000;

export type PayoutTotals = { paidOut: number; deferred: number };

type PayoutOutcome = 'paid' | 'deferred' | 'blocked' | 'ineligible' | 'already_completed';

type ChargeBlock = 'refunded' | 'disputed';

type TransferInput = {
  bidId: BidId;
  athleteId: AthleteId;
  paymentIntentId: StripePaymentIntentId;
  destinationAccountId: StripeConnectAccountId;
  grossAmountCents: Cents;
  commissionCents: Cents;
  payoutCents: Cents;
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function attemptSuffix(attempt: number | null): string {
  return attempt === null ? '' : ` (attempt ${attempt})`;
}

@Injectable()
export class PayoutAuctionsUsecase {
  private readonly logger = new Logger(PayoutAuctionsUsecase.name);

  constructor(
    private readonly db: PayoutAuctionsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly notifier: PayoutNotifier,
  ) {}

  async execute(now: Date): Promise<PayoutTotals> {
    const totals: PayoutTotals = { paidOut: 0, deferred: 0 };
    const staleBefore = new Date(now.getTime() - PAYOUT_LEASE_MILLIS);

    await processInBatches<AuctionId, AuctionId>(
      (after, limit) => this.db.findDue(staleBefore, after, limit),
      (auctionId) => auctionId,
      async (page) => {
        for (const auctionId of page) {
          await this.payoutOne(auctionId, now, staleBefore, totals);
        }
      },
    );

    return totals;
  }

  private async payoutOne(auctionId: AuctionId, now: Date, staleBefore: Date, totals: PayoutTotals): Promise<void> {
    let attempt: number | null = null;

    try {
      const claimed = await this.db.claim(auctionId, now, staleBefore);

      if (!claimed) {
        return;
      }

      const target = await this.db.loadPayout(auctionId);

      if (target === null) {
        return;
      }

      attempt = target.attempt;

      const outcome = await this.payout(target, now);

      if (outcome === 'paid') {
        totals.paidOut += 1;
      }

      if (outcome === 'deferred' || outcome === 'blocked') {
        totals.deferred += 1;
      }
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${auctionId} payout deferred${attemptSuffix(attempt)}: ${describeError(error)}`);
    }
  }

  private async payout(target: PayoutTarget, now: Date): Promise<PayoutOutcome> {
    if (target.wonBid === null || target.captured === null) {
      this.logger.error(`Auction ${target.auctionId} is PROOF_APPROVED but has no winning bid or captured escrow`);

      return 'deferred';
    }

    const wonBid = target.wonBid;
    const captured = target.captured;

    if (captured.amountCents !== wonBid.amountCents) {
      this.logger.error(
        `Auction ${target.auctionId} captured amount ${captured.amountCents} does not match winning bid ${wonBid.amountCents}`,
      );

      return 'deferred';
    }

    const athlete = target.athlete;

    if (
      athlete.emailVerifiedAt === null ||
      athlete.isBanned ||
      athlete.connectAccountId === null ||
      !athlete.detailsSubmitted ||
      !athlete.payoutsEnabled
    ) {
      await this.db.releaseClaim(target.auctionId);

      return 'ineligible';
    }

    const { commissionCents, payoutCents } = computeCommission(captured.amountCents);
    const transferInput: TransferInput = {
      bidId: wonBid.bidId,
      athleteId: athlete.athleteId,
      paymentIntentId: captured.paymentIntentId,
      destinationAccountId: athlete.connectAccountId,
      grossAmountCents: captured.amountCents,
      commissionCents,
      payoutCents,
    };
    let transferId = await this.findExistingTransfer(target);

    if (transferId === null) {
      const block = await this.chargeBlock(captured.paymentIntentId);

      if (block !== null) {
        this.logger.error(
          `payout_blocked_charge_${block} auction=${target.auctionId} intent=${captured.paymentIntentId}`,
        );
        await this.db.releaseClaim(target.auctionId);

        return 'blocked';
      }

      transferId = await this.createTransfer(target, transferInput);
    }

    if (transferId === null) {
      return 'deferred';
    }

    const moved = await this.db.markCompleted({
      auctionId: target.auctionId,
      athleteId: athlete.athleteId,
      commissionCents,
      lifetimeIncrementCents: captured.amountCents,
      stripeTransferId: transferId,
      paidOutAt: now,
    });

    if (!moved) {
      return 'already_completed';
    }

    await this.notifier.notify(target, commissionCents, payoutCents);

    return 'paid';
  }

  private async findExistingTransfer(target: PayoutTarget): Promise<StripeTransferId | null> {
    if (target.attempt <= 1) {
      return null;
    }

    return this.stripe.findTransferForAuction(target.auctionId);
  }

  private async chargeBlock(paymentIntentId: StripePaymentIntentId): Promise<ChargeBlock | null> {
    const intent = await this.stripe.retrieveIntent(paymentIntentId, { withDispute: true });

    if (intent.refundedCents > 0) {
      return 'refunded';
    }

    if (intent.dispute === 'won') {
      return null;
    }

    if (intent.disputed) {
      return 'disputed';
    }

    return null;
  }

  private async createTransfer(target: PayoutTarget, input: TransferInput): Promise<StripeTransferId | null> {
    const creation = await this.stripe.createTransfer({
      auctionId: target.auctionId,
      bidId: input.bidId,
      athleteId: input.athleteId,
      paymentIntentId: input.paymentIntentId,
      destinationAccountId: input.destinationAccountId,
      grossAmountCents: input.grossAmountCents,
      commissionCents: input.commissionCents,
      payoutCents: input.payoutCents,
    });

    if (creation.outcome === 'destination_not_ready') {
      this.logger.error(
        `Auction ${target.auctionId} payout blocked: Connect account ${input.destinationAccountId} not ready (${creation.reason})`,
      );

      return null;
    }

    return creation.transferId;
  }
}

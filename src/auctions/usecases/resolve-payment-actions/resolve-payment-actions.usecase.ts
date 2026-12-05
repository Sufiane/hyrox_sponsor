import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId } from '../../../common/ids';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { proofDeadline } from '../../auction-window';
import { processInBatches } from '../../process-in-batches';
import { RunnerUpFallback, type FallbackResult } from '../settle-auctions/runner-up-fallback';
import { SettleAuctionsUsecaseDb } from '../settle-auctions/settle-auctions.usecase.db';
import { SettlementNotifier } from '../settle-auctions/settlement-notifier';
import { ResolvePaymentActionsUsecaseDb, type AwaitingPayment } from './resolve-payment-actions.usecase.db';

export type ResolveTotals = { recovered: number; expired: number; handedOver: number; deferred: number };

type Resolution = 'recovered' | 'expired' | 'handed_over' | 'deferred' | 'unchanged';

const COUNTERS: Record<Exclude<Resolution, 'unchanged'>, keyof ResolveTotals> = {
  recovered: 'recovered',
  expired: 'expired',
  handed_over: 'handedOver',
  deferred: 'deferred',
};

const FALLBACK_RESOLUTIONS: Record<FallbackResult, Resolution> = {
  handed_over: 'handed_over',
  exhausted: 'expired',
  deferred: 'deferred',
  lost_race: 'unchanged',
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class ResolvePaymentActionsUsecase {
  private readonly logger = new Logger(ResolvePaymentActionsUsecase.name);

  constructor(
    private readonly db: ResolvePaymentActionsUsecaseDb,
    private readonly settleDb: SettleAuctionsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly fallback: RunnerUpFallback,
    private readonly notifier: SettlementNotifier,
  ) {}

  async execute(now: Date): Promise<ResolveTotals> {
    const totals: ResolveTotals = { recovered: 0, expired: 0, handedOver: 0, deferred: 0 };

    await processInBatches<AuctionId, AuctionId>(
      (after, limit) => this.db.findAwaiting(after, limit),
      (auctionId) => auctionId,
      async (page) => {
        for (const auctionId of page) {
          await this.resolveOne(auctionId, now, totals);
        }
      },
    );

    return totals;
  }

  private async resolveOne(auctionId: AuctionId, now: Date, totals: ResolveTotals): Promise<void> {
    try {
      const awaiting = await this.db.loadAwaiting(auctionId);

      if (awaiting === null) {
        totals.deferred += 1;
        this.logger.error(`Auction ${auctionId} is waiting for a bidder but its waiting state could not be loaded`);

        return;
      }

      const resolution = await this.resolve(awaiting, now);

      if (resolution !== 'unchanged') {
        totals[COUNTERS[resolution]] += 1;
      }
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${auctionId} payment action resolution deferred: ${describeError(error)}`);
    }
  }

  private async resolve(awaiting: AwaitingPayment, now: Date): Promise<Resolution> {
    const intent = await this.stripe.retrieveRecoveryIntent(awaiting.paymentIntentId);

    if (intent.status === 'succeeded') {
      return this.recover(awaiting);
    }

    if (intent.status === 'processing') {
      return 'unchanged';
    }

    if (intent.status === 'confirmable') {
      if (now.getTime() < awaiting.deadlineAt.getTime()) {
        return 'unchanged';
      }

      const raced = await this.cancelIntent(awaiting);

      if (raced === 'succeeded') {
        return this.recover(awaiting);
      }
    }

    return this.expire(awaiting);
  }

  private async cancelIntent(awaiting: AwaitingPayment): Promise<'canceled' | 'succeeded'> {
    try {
      await this.stripe.cancelHold(awaiting.paymentIntentId);

      return 'canceled';
    } catch (cancelError) {
      const recheck = await this.stripe.retrieveRecoveryIntent(awaiting.paymentIntentId);

      if (recheck.status === 'succeeded') {
        return 'succeeded';
      }

      throw cancelError;
    }
  }

  private async recover(awaiting: AwaitingPayment): Promise<Resolution> {
    const { auctionId, bid, paymentIntentId } = awaiting;
    const moved = await this.settleDb.markPaid({
      auctionId,
      bidId: bid.bidId,
      paymentIntentId,
      amountCents: bid.amountCents,
      proofDeadlineAt: proofDeadline(awaiting.raceDate),
    });

    if (!moved) {
      this.logger.error(
        `Auction ${auctionId} bid ${bid.bidId} money already collected on ${paymentIntentId} but the auction was settled by another writer`,
      );

      return 'unchanged';
    }

    await this.notifier.notify(auctionId, bid.bidId, 'paid');

    return 'recovered';
  }

  private async expire(awaiting: AwaitingPayment): Promise<Resolution> {
    const { auctionId, bid, paymentIntentId, raceDate } = awaiting;
    const result = await this.fallback.fallBackFrom({
      settlement: { auctionId, raceDate },
      failedBid: bid,
      failedCharge: { bidId: bid.bidId, paymentIntentId, amountCents: bid.amountCents },
    });

    return FALLBACK_RESOLUTIONS[result];
  }
}

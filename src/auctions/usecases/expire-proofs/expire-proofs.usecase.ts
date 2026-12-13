import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId } from '../../../common/ids';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { computeProcessingFee } from '../../processing-fee';
import { processInBatches } from '../../process-in-batches';
import { ExpireNotifier } from './expire-notifier';
import { ExpireProofsUsecaseDb, type ExpireTarget, type RemindTarget } from './expire-proofs.usecase.db';

export const EXPIRY_LEASE_MILLIS = 300_000;
export const REMINDER_WINDOW_MILLIS = 43_200_000;

export type ExpiryTotals = { remindersSent: number; forfeited: number; deferred: number };

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function attemptSuffix(attempt: number | null): string {
  return attempt === null ? '' : ` (attempt ${attempt})`;
}

@Injectable()
export class ExpireProofsUsecase {
  private readonly logger = new Logger(ExpireProofsUsecase.name);

  constructor(
    private readonly db: ExpireProofsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly notifier: ExpireNotifier,
  ) {}

  async execute(now: Date): Promise<ExpiryTotals> {
    const totals: ExpiryTotals = { remindersSent: 0, forfeited: 0, deferred: 0 };
    const staleBefore = new Date(now.getTime() - EXPIRY_LEASE_MILLIS);
    const remindBefore = new Date(now.getTime() + REMINDER_WINDOW_MILLIS);

    await processInBatches<RemindTarget, AuctionId>(
      (after, limit) => this.db.findRemindable(now, remindBefore, after, limit),
      (target) => target.auctionId,
      async (page) => {
        for (const target of page) {
          await this.remindOne(target, now, totals);
        }
      },
    );

    await processInBatches<AuctionId, AuctionId>(
      async (after, limit) => {
        const targets = await this.db.findExpirable(now, staleBefore, after, limit);

        return targets.map((target) => target.auctionId);
      },
      (auctionId) => auctionId,
      async (page) => {
        for (const auctionId of page) {
          await this.expireOne(auctionId, now, staleBefore, totals);
        }
      },
    );

    return totals;
  }

  private async remindOne(target: RemindTarget, now: Date, totals: ExpiryTotals): Promise<void> {
    try {
      const claimed = await this.db.claimReminder(target.auctionId, now);

      if (!claimed) {
        return;
      }

      await this.notifier.notifyReminder(target);

      totals.remindersSent += 1;
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${target.auctionId} proof reminder deferred: ${describeError(error)}`);
    }
  }

  private async expireOne(auctionId: AuctionId, now: Date, staleBefore: Date, totals: ExpiryTotals): Promise<void> {
    let attempt: number | null = null;

    try {
      const claimed = await this.db.claim(auctionId, now, staleBefore);

      if (!claimed) {
        return;
      }

      const target = await this.db.loadExpireTarget(auctionId);

      if (target === null) {
        return;
      }

      attempt = target.attempt;

      const outcome = await this.expire(target, now);

      if (outcome === 'forfeited') {
        totals.forfeited += 1;
      }

      if (outcome === 'deferred') {
        totals.deferred += 1;
      }
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${auctionId} expiry deferred${attemptSuffix(attempt)}: ${describeError(error)}`);
    }
  }

  private async expire(target: ExpireTarget, now: Date): Promise<'forfeited' | 'deferred' | 'lost_race'> {
    if (target.wonBid === null || target.captured === null) {
      this.logger.error(`Auction ${target.auctionId} is awaiting proof but has no winning bid or captured escrow`);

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

    const { amountCents: feeCents, refundCents } = computeProcessingFee(captured.amountCents);

    if (refundCents > 0) {
      const refund = await this.stripe.refundPaymentIntent({
        paymentIntentId: captured.paymentIntentId,
        amountCents: refundCents,
        auctionId: target.auctionId,
        bidId: wonBid.bidId,
        attempt: target.attempt,
      });

      if (refund.outcome === 'refund_not_ready') {
        this.logger.error(`Auction ${target.auctionId} refund not ready (${refund.reason})`);

        return 'deferred';
      }
    }

    const expired = await this.db.markExpired({
      auctionId: target.auctionId,
      refund:
        refundCents > 0
          ? { bidId: wonBid.bidId, paymentIntentId: captured.paymentIntentId, amountCents: refundCents }
          : null,
      processingFeeCents: feeCents,
      refundCents,
      athleteId: target.athlete.athleteId,
      deadlineAt: target.proofDeadlineAt,
      claimedAt: now,
    });

    if (!expired.moved) {
      this.logger.warn(`Auction ${target.auctionId} was expired by another writer`);

      return 'lost_race';
    }

    await this.notifier.notifyRefund(target, feeCents, refundCents);

    if (expired.ban !== null) {
      this.logger.warn(
        `Athlete ${target.athlete.athleteId} was banned by the missed deadline on auction ${target.auctionId}`,
      );

      await this.notifier.notifyBan(target, expired.ban);
    }

    return 'forfeited';
  }
}

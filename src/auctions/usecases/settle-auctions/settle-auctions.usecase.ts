import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import type { AuctionId, BidId } from '../../../common/ids';
import { StripeIdempotencyConflictError } from '../../../common/stripe-errors';
import type { StripePaymentIntentId } from '../../../common/stripe-ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway, type CardCharge, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import { earlierChargeWaitDeadline, paymentActionDeadline, proofDeadline } from '../../auction-window';
import { processInBatches } from '../../process-in-batches';
import { classifyEarlierCharge, pickEarlierCharge } from './earlier-charge';
import {
  SettleAuctionsUsecaseDb,
  type SavedCard,
  type Settlement,
  type StaleHold,
  type WinningBid,
} from './settle-auctions.usecase.db';
import { RunnerUpFallback, type FallbackResult } from './runner-up-fallback';
import { SettlementNotifier } from './settlement-notifier';

export const SETTLEMENT_LEASE_MILLIS = 300_000;

export type SettleTotals = {
  paid: number;
  paymentFailed: number;
  handedOver: number;
  deferred: number;
  actionRequired: number;
};

type Collection =
  | { outcome: 'paid'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'action_required'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'failed'; failedPaymentIntentId: StripePaymentIntentId | null; declined: boolean }
  | { outcome: 'pending' };

type SettlementResult = 'paid' | 'payment_failed' | 'handed_over' | 'already_settled' | 'deferred' | 'action_required';

const FALLBACK_RESULTS: Record<FallbackResult, SettlementResult> = {
  handed_over: 'handed_over',
  exhausted: 'payment_failed',
  lost_race: 'already_settled',
  deferred: 'deferred',
};

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function attemptSuffix(attempt: number | null): string {
  return attempt === null ? '' : ` (attempt ${attempt})`;
}

@Injectable()
export class SettleAuctionsUsecase {
  private readonly logger = new Logger(SettleAuctionsUsecase.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly escrow: EscrowTransactionService,
    private readonly notifier: SettlementNotifier,
    private readonly fallback: RunnerUpFallback,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async execute(now: Date): Promise<SettleTotals> {
    const totals: SettleTotals = { paid: 0, paymentFailed: 0, handedOver: 0, deferred: 0, actionRequired: 0 };
    const staleBefore = new Date(now.getTime() - SETTLEMENT_LEASE_MILLIS);

    await processInBatches<AuctionId, AuctionId>(
      (after, limit) => this.db.findPending(staleBefore, after, limit),
      (auctionId) => auctionId,
      async (page) => {
        for (const auctionId of page) {
          await this.settleOne(auctionId, now, staleBefore, totals);
        }
      },
    );

    return totals;
  }

  private async settleOne(auctionId: AuctionId, now: Date, staleBefore: Date, totals: SettleTotals): Promise<void> {
    let attempt: number | null = null;

    try {
      const claimed = await this.db.claim(auctionId, now, staleBefore);

      if (!claimed) {
        return;
      }

      const settlement = await this.db.loadSettlement(auctionId);

      if (settlement === null) {
        return;
      }

      attempt = settlement.attempt;
      const result = await this.settle(settlement, now);

      if (result === 'paid') {
        totals.paid += 1;
      }

      if (result === 'payment_failed') {
        totals.paymentFailed += 1;
      }

      if (result === 'handed_over') {
        totals.handedOver += 1;
      }

      if (result === 'deferred') {
        totals.deferred += 1;
      }

      if (result === 'action_required') {
        totals.actionRequired += 1;
      }
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${auctionId} settlement deferred${attemptSuffix(attempt)}: ${describeError(error)}`);
    }
  }

  private async settle(settlement: Settlement, now: Date): Promise<SettlementResult> {
    await this.releaseStaleHolds(settlement);

    const winner = settlement.winner;

    if (winner === null) {
      this.logger.error(`Auction ${settlement.auctionId} is awaiting payment but has no winning bid`);

      return this.failWithoutWinner(settlement);
    }

    const collection = await this.collect(settlement, winner, now);

    if (collection.outcome === 'pending') {
      return 'deferred';
    }

    if (collection.outcome === 'failed') {
      return this.fail(settlement, winner, collection.failedPaymentIntentId, collection.declined);
    }

    if (collection.outcome === 'action_required') {
      return this.enterWaiting(settlement, winner, collection.paymentIntentId, now);
    }

    const moved = await this.db.markPaid({
      auctionId: settlement.auctionId,
      bidId: winner.bidId,
      paymentIntentId: collection.paymentIntentId,
      amountCents: winner.amountCents,
      proofDeadlineAt: proofDeadline(settlement.raceDate),
    });

    if (!moved) {
      this.logger.error(
        `settlement_cas_lost_after_capture: Auction ${settlement.auctionId} bid ${winner.bidId} money already collected on ${collection.paymentIntentId} but the auction was settled by another writer`,
      );

      return 'already_settled';
    }

    await this.notifier.notify(settlement.auctionId, winner.bidId, 'paid');

    return 'paid';
  }

  private async collect(settlement: Settlement, winner: WinningBid, now: Date): Promise<Collection> {
    const hold = settlement.hold;

    if (hold !== null) {
      const capture = await this.stripe.captureHold(hold.paymentIntentId, winner.amountCents);

      if (capture.outcome === 'captured') {
        return { outcome: 'paid', paymentIntentId: hold.paymentIntentId };
      }

      this.logger.warn(
        `Auction ${settlement.auctionId} hold ${hold.paymentIntentId} unavailable (${capture.reason}, capture before ${hold.captureBefore?.toISOString() ?? 'unknown'}), charging the saved card`,
      );
      this.logFallbackCharge(settlement.auctionId, winner.bidId, capture.reason);
      await this.escrow.releaseHold({
        bidId: winner.bidId,
        paymentIntentId: hold.paymentIntentId,
        amountCents: hold.amountCents,
      });
    } else {
      this.logFallbackCharge(settlement.auctionId, winner.bidId, null);
    }

    return this.chargeSavedCard(settlement, winner, now);
  }

  private logFallbackCharge(auctionId: AuctionId, bidId: BidId, captureReason: string | null): void {
    let reason = 'no_hold';

    if (captureReason !== null) {
      reason = captureReason === 'charge_expired_for_capture' ? 'hold_expired' : 'hold_unavailable';
    }

    this.logger.log(`settlement_hold_fallback_charge auction=${auctionId} bid=${bidId} reason=${reason}`);
  }

  private async chargeSavedCard(settlement: Settlement, winner: WinningBid, now: Date): Promise<Collection> {
    let card: SavedCard;

    if (settlement.pinnedCard !== null) {
      if (settlement.card?.paymentMethodId !== settlement.pinnedCard.paymentMethodId) {
        this.logger.warn(
          `Auction ${settlement.auctionId} bid ${winner.bidId} charging pinned card ${settlement.pinnedCard.paymentMethodId} instead of current default ${settlement.card?.paymentMethodId ?? 'none'}`,
        );
      }

      card = settlement.pinnedCard;

      const earlier = await this.resolveEarlierCharge(settlement, winner, card, now);

      if (earlier !== null) {
        return earlier;
      }
    } else if (settlement.card === null) {
      this.logger.warn(`Auction ${settlement.auctionId} bid ${winner.bidId} has no saved card to charge`);

      return { outcome: 'failed', failedPaymentIntentId: null, declined: false };
    } else {
      const pinned = await this.db.pinCloseChargeCard(winner.bidId, settlement.card.paymentMethodId);
      this.logger.log(`Auction ${settlement.auctionId} bid ${winner.bidId} pinned close-charge card ${pinned}`);
      card = { customerId: settlement.card.customerId, paymentMethodId: pinned };
    }

    const charge = await this.submitCharge(settlement, winner, card);

    if (charge.outcome === 'processing') {
      this.logger.warn(
        `settlement_close_charge_processing: Auction ${settlement.auctionId} bid ${winner.bidId} close charge ${charge.paymentIntentId} is processing, waiting`,
      );

      return { outcome: 'pending' };
    }

    if (charge.outcome === 'charged') {
      return { outcome: 'paid', paymentIntentId: charge.paymentIntentId };
    }

    if (charge.outcome === 'authentication_required') {
      return this.awaitAuthentication(settlement, winner, charge.paymentIntentId, now);
    }

    const failedPaymentIntentId = charge.outcome === 'declined' ? charge.paymentIntentId : null;

    this.logger.warn(
      `Auction ${settlement.auctionId} payment failed for bid ${winner.bidId} (${charge.outcome}: ${charge.reason}, intent ${failedPaymentIntentId ?? 'none'})`,
    );

    return { outcome: 'failed', failedPaymentIntentId, declined: true };
  }

  private async resolveEarlierCharge(
    settlement: Settlement,
    winner: WinningBid,
    card: SavedCard,
    now: Date,
  ): Promise<Collection | null> {
    const found = await this.stripe.findCloseCharges(card.customerId, winner.bidId);

    this.flagDuplicateCharges(settlement, winner, found);

    const earlier = pickEarlierCharge(found, winner.amountCents);
    const kind = classifyEarlierCharge(earlier, winner.amountCents);

    if (earlier === null) {
      return null;
    }

    const where = `Auction ${settlement.auctionId} bid ${winner.bidId} earlier close charge ${earlier.id}`;

    if (kind === 'processing') {
      this.logger.warn(`settlement_close_charge_processing: ${where} is processing, waiting`);
    } else {
      this.logger.warn(`${where} found with status ${earlier.status}, not charging again`);
    }

    if (kind === 'adopt') {
      return { outcome: 'paid', paymentIntentId: earlier.id };
    }

    if (kind === 'authenticate') {
      return this.awaitAuthentication(settlement, winner, earlier.id, now);
    }

    if (kind === 'fail') {
      return { outcome: 'failed', failedPaymentIntentId: earlier.id, declined: false };
    }

    if (kind === 'needs_staff') {
      this.logger.error(`settlement_earlier_charge_unadoptable: ${where} needs staff review`);
    }

    if (now.getTime() >= earlierChargeWaitDeadline(earlier.createdAt, settlement.raceDate).getTime()) {
      this.logger.error(`settlement_earlier_charge_wait_expired: ${where} still ${earlier.status}, failing the bid`);

      return { outcome: 'failed', failedPaymentIntentId: null, declined: false };
    }

    return { outcome: 'pending' };
  }

  private async awaitAuthentication(
    settlement: Settlement,
    winner: WinningBid,
    paymentIntentId: StripePaymentIntentId,
    now: Date,
  ): Promise<Collection> {
    const recoveryOn = this.config.get('PAYMENT_RECOVERY_BASE_URL', { infer: true }) !== undefined;

    if (recoveryOn && settlement.raceDate.getTime() > now.getTime()) {
      return { outcome: 'action_required', paymentIntentId };
    }

    if (!(await this.cancelIntent(settlement, winner, paymentIntentId))) {
      return { outcome: 'pending' };
    }

    return { outcome: 'failed', failedPaymentIntentId: paymentIntentId, declined: false };
  }

  private async enterWaiting(
    settlement: Settlement,
    winner: WinningBid,
    paymentIntentId: StripePaymentIntentId,
    now: Date,
  ): Promise<SettlementResult> {
    const moved = await this.db.markActionRequired({
      auctionId: settlement.auctionId,
      paymentIntentId,
      deadlineAt: paymentActionDeadline(now, settlement.raceDate),
    });

    if (!moved) {
      this.logger.warn(`Auction ${settlement.auctionId} was settled by another writer before waiting for the bidder`);

      return 'already_settled';
    }

    await this.notifier.notify(settlement.auctionId, winner.bidId, 'action_required');

    return 'action_required';
  }

  private flagDuplicateCharges(settlement: Settlement, winner: WinningBid, found: readonly IntentSnapshot[]): void {
    const charged = found.filter((intent) => intent.status === 'succeeded' && intent.refundedCents === 0);

    if (charged.length < 2) {
      return;
    }

    this.logger.error(
      `payment_reconciliation_duplicate_charge: Auction ${settlement.auctionId} bid ${winner.bidId} has succeeded close charges ${charged.map((intent) => intent.id).join(', ')}`,
    );
  }

  private async cancelIntent(
    settlement: Settlement,
    winner: WinningBid,
    paymentIntentId: StripePaymentIntentId,
  ): Promise<boolean> {
    try {
      await this.stripe.cancelHold(paymentIntentId);

      return true;
    } catch (cancelError) {
      this.logger.error(
        `Auction ${settlement.auctionId} bid ${winner.bidId} close charge ${paymentIntentId} could not be canceled, deferring: ${describeError(cancelError)}`,
      );

      return false;
    }
  }

  private async submitCharge(
    settlement: Settlement,
    winner: WinningBid,
    card: NonNullable<Settlement['card']>,
  ): Promise<CardCharge> {
    try {
      return await this.stripe.chargeSavedCard({
        customerId: card.customerId,
        paymentMethodId: card.paymentMethodId,
        amountCents: winner.amountCents,
        auctionId: settlement.auctionId,
        bidId: winner.bidId,
        bidderId: winner.bidderId,
      });
    } catch (error) {
      if (error instanceof StripeIdempotencyConflictError) {
        this.logger.error(
          `Auction ${settlement.auctionId} bid ${winner.bidId} close charge rejected: the idempotency key was already used with a different card, which card pinning should make unreachable (pre-deploy window or pin bug)`,
        );
      }

      throw error;
    }
  }

  private async fail(
    settlement: Settlement,
    failedBid: WinningBid,
    failedPaymentIntentId: StripePaymentIntentId | null,
    declined: boolean,
  ): Promise<SettlementResult> {
    const failedCharge =
      failedPaymentIntentId === null
        ? null
        : { bidId: failedBid.bidId, paymentIntentId: failedPaymentIntentId, amountCents: failedBid.amountCents };
    const result = await this.fallback.fallBackFrom({
      settlement,
      failedBid,
      failedCharge,
      strikeReason: declined ? BIDDER_STRIKE_REASON.PAYMENT_FAILED : undefined,
    });

    return FALLBACK_RESULTS[result];
  }

  private async failWithoutWinner(settlement: Settlement): Promise<SettlementResult> {
    const moved = await this.db.markPaymentFailed({
      auctionId: settlement.auctionId,
      failedBidId: null,
      failedCharge: null,
    });

    if (!moved) {
      this.logger.warn(`Auction ${settlement.auctionId} was settled by another writer`);

      return 'already_settled';
    }

    return 'payment_failed';
  }

  private async releaseStaleHolds(settlement: Settlement): Promise<void> {
    for (const staleHold of settlement.staleHolds) {
      await this.escrow.releaseHold(staleHold).catch((error: unknown) => {
        this.logStaleRelease(settlement.auctionId, staleHold, error);
      });
    }
  }

  private logStaleRelease(auctionId: AuctionId, staleHold: StaleHold, error: unknown): void {
    this.logger.error(
      `Auction ${auctionId} lost bid ${staleHold.bidId} hold ${staleHold.paymentIntentId} release failed: ${describeError(error)}`,
    );
  }
}

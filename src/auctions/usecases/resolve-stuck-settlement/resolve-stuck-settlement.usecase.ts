import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import type { AuctionId, StaffId } from '../../../common/ids';
import type { StripePaymentIntentId } from '../../../common/stripe-ids';
import { StripeGateway, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import { proofDeadline } from '../../auction-window';
import {
  classifyEarlierCharge,
  isAdoptableIgnoringDispute,
  pickEarlierCharge,
  type EarlierChargeClass,
} from '../settle-auctions/earlier-charge';
import { RunnerUpFallback, type FallbackResult } from '../settle-auctions/runner-up-fallback';
import { SETTLEMENT_LEASE_MILLIS } from '../settle-auctions/settle-auctions.usecase';
import {
  SettleAuctionsUsecaseDb,
  type Settlement,
  type WinningBid,
} from '../settle-auctions/settle-auctions.usecase.db';
import { SettlementNotifier } from '../settle-auctions/settlement-notifier';

type Inspection = {
  settlement: Settlement;
  winner: WinningBid;
  earlier: IntentSnapshot;
  kind: EarlierChargeClass;
};

@Injectable()
export class ResolveStuckSettlementUsecase {
  private readonly logger = new Logger(ResolveStuckSettlementUsecase.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly fallback: RunnerUpFallback,
    private readonly notifier: SettlementNotifier,
  ) {}

  async fail(auctionId: AuctionId, staffId: StaffId, now: Date): Promise<void> {
    const { settlement, winner, earlier, kind } = await this.loadWaiting(auctionId, now);

    if (kind === 'processing') {
      return this.decline(auctionId, 'charge_still_processing', `charge ${earlier.id} is still processing`);
    }

    if (kind !== 'needs_staff') {
      return this.decline(auctionId, 'charge_not_failable', `charge ${earlier.id} is ${kind}, the job handles it`);
    }

    this.logger.warn(`settlement_staff_action action=fail auction=${auctionId} staff=${staffId} intent=${earlier.id}`);

    let result: FallbackResult;

    try {
      result = await this.fallback.fallBackFrom({ settlement, failedBid: winner, failedCharge: null });
    } catch (error) {
      await this.db.releaseLease(auctionId);

      throw error;
    }

    if (result === 'lost_race') {
      this.logger.warn(`Auction ${auctionId} was settled by another writer during the staff fail`);

      throw new ConflictError('settlement_not_waiting');
    }

    if (result === 'deferred') {
      this.logger.warn(`Auction ${auctionId} staff fail deferred, the settle job will retry`);
    }
  }

  async adopt(
    auctionId: AuctionId,
    paymentIntentId: StripePaymentIntentId,
    staffId: StaffId,
    now: Date,
  ): Promise<void> {
    const { settlement, winner, earlier } = await this.loadWaiting(auctionId, now);

    if (earlier.id !== paymentIntentId) {
      return this.decline(
        auctionId,
        'charge_not_adoptable',
        `${paymentIntentId} is not the earlier charge ${earlier.id}`,
      );
    }

    if (!isAdoptableIgnoringDispute(earlier, winner.amountCents)) {
      return this.decline(auctionId, 'charge_not_adoptable', `charge ${earlier.id} is not a clean succeeded payment`);
    }

    this.logger.warn(`settlement_staff_action action=adopt auction=${auctionId} staff=${staffId} intent=${earlier.id}`);

    let moved: boolean;

    try {
      moved = await this.db.markPaid({
        auctionId,
        bidId: winner.bidId,
        paymentIntentId: earlier.id,
        amountCents: winner.amountCents,
        proofDeadlineAt: proofDeadline(settlement.raceDate),
      });
    } catch (error) {
      await this.db.releaseLease(auctionId);

      throw error;
    }

    if (!moved) {
      this.logger.error(
        `settlement_cas_lost_after_capture: Auction ${auctionId} bid ${winner.bidId} money already collected on ${earlier.id} but the auction was settled by another writer`,
      );

      throw new ConflictError('settlement_not_waiting');
    }

    await this.notifier.notify(auctionId, winner.bidId, 'paid');
  }

  private async loadWaiting(auctionId: AuctionId, now: Date): Promise<Inspection> {
    const staleBefore = new Date(now.getTime() - SETTLEMENT_LEASE_MILLIS);
    const state = await this.db.findLeaseState(auctionId);

    if (state === null) {
      this.logger.warn(`Staff settlement action on unknown auction ${auctionId}`);

      throw new NotFoundError('auction_not_found');
    }

    if (state.status !== 'CLOSED' || state.outcome !== 'PAYMENT_PENDING') {
      this.logger.warn(`Auction ${auctionId} is ${state.status}/${state.outcome}, not waiting on payment`);

      throw new ConflictError('settlement_not_waiting');
    }

    if (!(await this.db.claim(auctionId, now, staleBefore))) {
      this.logger.warn(`Auction ${auctionId} settlement lease is held, staff action refused`);

      throw new ConflictError('settlement_busy');
    }

    return this.inspect(auctionId);
  }

  private async inspect(auctionId: AuctionId): Promise<Inspection> {
    const settlement = await this.db.loadSettlement(auctionId);

    if (settlement === null) {
      await this.db.releaseLease(auctionId);
      this.logger.warn(`Auction ${auctionId} vanished after the staff claim`);

      throw new NotFoundError('auction_not_found');
    }

    const winner = settlement.winner;
    const card = settlement.pinnedCard;

    if (winner === null || card === null) {
      return this.decline(auctionId, 'no_earlier_charge', 'has no winner or pinned card');
    }

    let found: IntentSnapshot[];

    try {
      found = await this.stripe.findCloseCharges(card.customerId, winner.bidId);
    } catch (error) {
      await this.db.releaseLease(auctionId);

      throw error;
    }

    const earlier = pickEarlierCharge(found, winner.amountCents);

    if (earlier === null) {
      return this.decline(auctionId, 'no_earlier_charge', 'has no earlier close charge');
    }

    return { settlement, winner, earlier, kind: classifyEarlierCharge(earlier, winner.amountCents) };
  }

  private async decline(auctionId: AuctionId, code: string, detail: string): Promise<never> {
    await this.db.releaseLease(auctionId);
    this.logger.warn(`Auction ${auctionId} staff action declined: ${detail}`);

    throw new ConflictError(code);
  }
}

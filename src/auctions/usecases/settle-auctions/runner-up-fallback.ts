import { Injectable, Logger } from '@nestjs/common';
import type { BidderStrikeReason } from '../../../common/bidder-strike-reason';
import type { BidId } from '../../../common/ids';
import {
  SettleAuctionsUsecaseDb,
  type BidderStrikeCharge,
  type Settlement,
  type StaleHold,
  type WinningBid,
} from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

export const MAX_PAYER_ATTEMPTS = 3;
const CANDIDATE_RETRIES = 1;

export type FallbackResult = 'handed_over' | 'exhausted' | 'lost_race' | 'deferred';

export type FallbackInput = {
  settlement: Pick<Settlement, 'auctionId' | 'raceDate'>;
  failedBid: WinningBid;
  failedCharge: StaleHold | null;
  strikeReason?: BidderStrikeReason;
};

@Injectable()
export class RunnerUpFallback {
  private readonly logger = new Logger(RunnerUpFallback.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly notifier: SettlementNotifier,
  ) {}

  async fallBackFrom(input: FallbackInput): Promise<FallbackResult> {
    return this.fallBack(input, CANDIDATE_RETRIES);
  }

  private async fallBack(input: FallbackInput, retriesLeft: number): Promise<FallbackResult> {
    const { settlement, failedBid, failedCharge } = input;

    if (settlement.raceDate.getTime() <= Date.now()) {
      this.logger.warn(`Auction ${settlement.auctionId} race already started, no runner-up fallback`);

      return this.exhaust(input);
    }

    const lookup = await this.db.findFallbackCandidate(settlement.auctionId, failedBid.bidderId);

    if (lookup.candidate === null) {
      return this.exhaust(input);
    }

    if (lookup.failedAttempts + 1 >= MAX_PAYER_ATTEMPTS) {
      this.logger.warn(
        `Auction ${settlement.auctionId} reached ${MAX_PAYER_ATTEMPTS} payer attempts, no more fallback`,
      );

      return this.exhaust(input);
    }

    const handOver = await this.db.handOver({
      auctionId: settlement.auctionId,
      failedBidId: failedBid.bidId,
      failedCharge,
      nextBidId: lookup.candidate.bidId,
      strike: this.strikeFor(input),
    });

    if (handOver === 'candidate_unavailable') {
      return this.retryOrDefer(input, lookup.candidate.bidId, retriesLeft);
    }

    if (handOver !== 'handed_over') {
      this.logger.warn(`Auction ${settlement.auctionId} hand over to ${lookup.candidate.bidId} lost the race`);

      return 'lost_race';
    }

    await this.notifier.notify(settlement.auctionId, failedBid.bidId, 'handed_over');

    return 'handed_over';
  }

  private async retryOrDefer(input: FallbackInput, bidId: BidId, retriesLeft: number): Promise<FallbackResult> {
    const { auctionId } = input.settlement;

    if (retriesLeft > 0) {
      this.logger.warn(`Auction ${auctionId} runner-up ${bidId} is no longer available, looking again`);

      return this.fallBack(input, retriesLeft - 1);
    }

    this.logger.warn(`Auction ${auctionId} runner-up ${bidId} is still unavailable after retrying, deferring`);

    return 'deferred';
  }

  private async exhaust(input: FallbackInput): Promise<FallbackResult> {
    const { settlement, failedBid, failedCharge } = input;
    const moved = await this.db.markPaymentFailed({
      auctionId: settlement.auctionId,
      failedBidId: failedBid.bidId,
      failedCharge,
      strike: this.strikeFor(input),
    });

    if (!moved) {
      this.logger.warn(`Auction ${settlement.auctionId} was settled by another writer`);

      return 'lost_race';
    }

    await this.notifier.notify(settlement.auctionId, failedBid.bidId, 'payment_failed');

    return 'exhausted';
  }

  private strikeFor(input: FallbackInput): BidderStrikeCharge | undefined {
    if (input.strikeReason === undefined) {
      return undefined;
    }

    return { bidderId: input.failedBid.bidderId, reason: input.strikeReason };
  }
}

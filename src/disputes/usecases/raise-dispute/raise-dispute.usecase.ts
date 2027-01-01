import { Injectable, Logger } from '@nestjs/common';
import { BidderTokenService } from '../../../bidders/bidder-token.service';
import { ConflictError, InvalidValueError, NotFoundError, UnauthorizedError } from '../../../common/domain-error';
import type { AuctionId, DisputeId } from '../../../common/ids';
import { DisputeNotifier } from '../../dispute-notifier';
import type { RaiseDisputeInput, RaiseDisputeResult } from './raise-dispute-input';
import { RaiseDisputeUsecaseDb, type RaisingBidder, type RaiseContext } from './raise-dispute.usecase.db';

const ELIGIBLE_OUTCOMES = ['AWAITING_PROOF', 'PROOF_APPROVED'] as const;

@Injectable()
export class RaiseDisputeUsecase {
  private readonly logger = new Logger(RaiseDisputeUsecase.name);

  constructor(
    private readonly db: RaiseDisputeUsecaseDb,
    private readonly tokens: BidderTokenService,
    private readonly notifier: DisputeNotifier,
  ) {}

  async execute(input: RaiseDisputeInput): Promise<RaiseDisputeResult> {
    const reason = input.reason.trim();

    if (reason === '') {
      this.logger.warn(`Dispute on auction ${input.auctionId} raised with a blank reason`);

      throw new InvalidValueError('reason_required');
    }

    const bidder = await this.verifiedBidder(input.bidderToken);
    const context = await this.db.findRaiseContext(input.auctionId);

    this.assertRaiseable(input.auctionId, bidder, context);

    const outcome = await this.db.raise({ auctionId: input.auctionId, bidderId: bidder.id, reason });

    if (outcome.created) {
      this.logger.log(`Dispute ${outcome.disputeId} raised on auction ${input.auctionId} by bidder ${bidder.id}`);

      await this.notify(outcome.disputeId, input.auctionId, bidder, context);

      return { disputeId: outcome.disputeId, auctionId: input.auctionId, status: 'OPEN' };
    }

    return this.throwForMiss(input.auctionId, bidder);
  }

  private async notify(
    dispute: DisputeId,
    auction: AuctionId,
    bidder: RaisingBidder,
    context: RaiseContext | null,
  ): Promise<void> {
    try {
      const target = await this.db.findNotifyContext(auction);

      if (target === null) {
        this.logger.warn(`Dispute ${dispute} notification skipped: no context`);

        return;
      }

      await this.notifier.raised({
        disputeId: dispute,
        auctionId: auction,
        zone: target.zone,
        raceName: target.raceName,
        bidderEmail: bidder.email,
        athleteEmail: target.athleteEmail,
        athleteName: target.athleteName,
        amountCents: context?.wonBid?.amountCents ?? null,
        resolutionNotes: null,
      });
    } catch (error) {
      const errorClass = error instanceof Error ? error.constructor.name : typeof error;

      this.logger.warn(`Dispute ${dispute} notification skipped: ${errorClass}`);
    }
  }

  private async verifiedBidder(rawToken: string | undefined): Promise<RaisingBidder> {
    const verified = await this.tokens.verify(rawToken);
    const bidder = await this.db.findBidder(verified.bidderId);

    if (bidder === null) {
      this.logger.warn(`Bidder token presented for unknown bidder ${verified.bidderId}`);

      throw new UnauthorizedError('bidder_token_required');
    }

    this.tokens.assertCurrent(verified, { id: bidder.id, tokenVersion: bidder.tokenVersion });

    return bidder;
  }

  private assertRaiseable(auctionId: AuctionId, bidder: RaisingBidder, context: RaiseContext | null): void {
    if (context === null) {
      this.logger.warn(`Auction ${auctionId} not found`);

      throw new NotFoundError('auction_not_found');
    }

    if (context.wonBid === null || context.wonBid.bidderId !== bidder.id) {
      this.logger.warn(`Bidder ${bidder.id} is not the winner of auction ${auctionId}`);

      throw new NotFoundError('auction_not_found');
    }

    if (!ELIGIBLE_OUTCOMES.includes(context.outcome as (typeof ELIGIBLE_OUTCOMES)[number])) {
      this.logger.warn(`Auction ${auctionId} outcome ${context.outcome} is not dispute eligible`);

      throw new ConflictError('dispute_not_eligible');
    }

    if (context.captured === null) {
      this.logger.error(`Auction ${auctionId} won by bidder ${bidder.id} has no captured escrow row`);

      throw new InvalidValueError('captured_amount_mismatch');
    }

    if (context.openDispute !== null) {
      this.logger.warn(`Auction ${auctionId} already has open dispute ${context.openDispute.id}`);

      throw new ConflictError('dispute_already_open');
    }
  }

  private async throwForMiss(auctionId: AuctionId, bidder: RaisingBidder): Promise<never> {
    const context = await this.db.findRaiseContext(auctionId);

    this.assertRaiseable(auctionId, bidder, context);

    this.logger.warn(`Dispute on auction ${auctionId} lost a race with a concurrent change`);

    throw new ConflictError('dispute_not_eligible');
  }
}

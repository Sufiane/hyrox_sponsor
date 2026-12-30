import {
  BIDDER_AUCTION_BID_LIMIT,
  type BidderAuctionDetailJson,
  type BidderDisputeJson,
  type BidderProofJson,
} from '@hyrox-sponsor/shared/bidder-portal';
import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../../../common/domain-error';
import { displayName } from '../../../public-results/display-name';
import { BidderAuthenticator } from '../../bidder-authenticator';
import { collapseBids, toDisputeState, toProofState } from '../../bidder-portal-mapper';
import { deriveStanding } from '../../bidder-standing';
import { canRaiseDispute } from './can-raise-dispute';
import type { GetBidderAuctionInput } from './get-bidder-auction-input';
import { GetBidderAuctionUsecaseDb, type BidderAuctionDetailRecord } from './get-bidder-auction.usecase.db';

function toProof(record: BidderAuctionDetailRecord): BidderProofJson {
  const { proof } = record;

  return {
    state: toProofState(proof?.reviewStatus ?? null),
    submittedAt: proof?.submittedAt.toISOString() ?? null,
    reviewedAt: proof?.reviewedAt?.toISOString() ?? null,
    mediaKind: proof?.mediaKind ?? null,
    deadlineAt: record.outcome === 'AWAITING_PROOF' ? (record.proofDeadlineAt?.toISOString() ?? null) : null,
  };
}

function toDispute(record: BidderAuctionDetailRecord, canRaise: boolean): BidderDisputeJson | null {
  const { latestDispute } = record;

  if (latestDispute === null) {
    return null;
  }

  return {
    state: toDisputeState(latestDispute.status),
    raisedAt: latestDispute.createdAt.toISOString(),
    resolvedAt: latestDispute.resolvedAt?.toISOString() ?? null,
    canRaise,
  };
}

@Injectable()
export class GetBidderAuctionUsecase {
  private readonly logger = new Logger(GetBidderAuctionUsecase.name);

  constructor(
    private readonly db: GetBidderAuctionUsecaseDb,
    private readonly authenticator: BidderAuthenticator,
  ) {}

  async execute(input: GetBidderAuctionInput): Promise<BidderAuctionDetailJson> {
    const bidder = await this.authenticator.authenticate(input.bidderToken);
    const record = await this.db.findBidderAuction(input.auctionId, bidder);
    const mine = record === null ? null : collapseBids(record.myBids);

    if (record === null || mine === null) {
      this.logger.warn(`Bidder ${bidder} has no bids on auction ${input.auctionId}`);

      throw new NotFoundError('auction_not_found');
    }

    const standing = deriveStanding(mine.status, record.status, record.outcome);
    const isWinner = standing === 'won' || standing === 'refunded';
    const canRaise = canRaiseDispute({
      isWinner,
      outcome: record.outcome,
      proofReviewStatus: record.proof?.reviewStatus ?? null,
      latestDisputeStatus: record.latestDispute?.status ?? null,
    });

    return {
      auctionId: record.auctionId,
      zone: record.zone,
      auctionStatus: record.status,
      closeAt: record.closeAt.toISOString(),
      athlete: { id: record.athlete.id, displayName: displayName(record.athlete.name) },
      race: {
        id: record.race.id,
        name: record.race.name,
        location: record.race.location,
        date: record.race.date.toISOString(),
      },
      standing,
      currentBidCents: record.standingAmountCents,
      myBids: record.myBids.slice(0, BIDDER_AUCTION_BID_LIMIT).map((bid) => ({
        amountCents: bid.amountCents,
        placedAt: bid.placedAt.toISOString(),
        status: bid.status,
      })),
      proof: isWinner ? toProof(record) : null,
      dispute: isWinner ? toDispute(record, canRaise) : null,
      canRaiseDispute: canRaise,
      serverNow: new Date().toISOString(),
    };
  }
}

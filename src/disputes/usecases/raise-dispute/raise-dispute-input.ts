import type { AuctionId, DisputeId } from '../../../common/ids';

export type RaiseDisputeInput = {
  auctionId: AuctionId;
  bidderToken: string | undefined;
  reason: string;
};

export type RaiseDisputeResult = {
  disputeId: DisputeId;
  auctionId: AuctionId;
  status: 'OPEN';
};

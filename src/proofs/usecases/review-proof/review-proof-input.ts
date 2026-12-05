import type { AuctionId, StaffId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';

export type ReviewProofInput = {
  auctionId: AuctionId;
  decision: 'APPROVE' | 'REJECT';
  reviewerId: StaffId;
  reviewedMediaKey: SponsorshipProofKey;
  reason: string | null;
};

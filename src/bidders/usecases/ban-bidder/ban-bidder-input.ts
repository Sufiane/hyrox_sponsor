import type { BidderId, StaffId } from '../../../common/ids';

export type BanBidderInput = {
  bidderId: BidderId;
  staffId: StaffId;
  durationDays: number | undefined;
};

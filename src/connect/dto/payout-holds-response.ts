import type { RaceEntryId } from '../../common/ids';
import type { ConnectStatus } from '../connect-status';

export type PayoutHoldKind = 'AWAITING_OPEN' | 'AWAITING_PAYOUT';

export type PayoutHold = {
  kind: PayoutHoldKind;
  raceEntryId: RaceEntryId;
  raceName: string;
  raceDate: Date;
  auctionCount: number;
  since: Date;
  deadlineAt: Date | null;
};

export type PayoutHoldsResponse = {
  payoutStatus: ConnectStatus;
  holds: PayoutHold[];
};

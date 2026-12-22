import type { NormalizedEmail } from '../../../common/email';
import type { AthleteId, AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { ConnectStatus } from '../../../connect/connect-status';

export type NotificationContext = {
  auctionId: AuctionId;
  bidId: BidId;
  zone: string;
  raceName: string;
  raceTimezone: string;
  raceDate: Date;
  proofDeadlineAt: Date | null;
  actionDeadlineAt: Date | null;
  recoveryLink: string | null;
  amountCents: Cents;
  athlete: { name: string; email: NormalizedEmail };
  athleteId: AthleteId;
  payoutStatus: ConnectStatus;
  bidderEmail: NormalizedEmail;
  isFallback: boolean;
};

import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';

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
  bidderEmail: NormalizedEmail;
  isFallback: boolean;
};

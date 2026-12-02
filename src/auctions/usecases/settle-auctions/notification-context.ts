import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId } from '../../../common/ids';
import type { Cents } from '../../../common/money';

export type NotificationContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  raceTimezone: string;
  raceDate: Date;
  proofDeadlineAt: Date | null;
  amountCents: Cents;
  athlete: { name: string; email: NormalizedEmail };
  bidderEmail: NormalizedEmail;
};

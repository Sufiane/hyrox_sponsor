import { Injectable } from '@nestjs/common';
import { bidderId, type BidderStrikeId, type StaffId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { activeStrikeWhere } from '../../bidder-strike-recorder.db';
import { BidderStrikeConfig } from '../../bidder-strike.config';
import { BAN_REASON_STRIKE_LIMIT, isBidderBanned, strikeCutoff } from '../../bidder-strike.policy';

export type ReverseBidderStrikeDbInput = {
  strikeId: BidderStrikeId;
  staffId: StaffId;
  at: Date;
};

export type ReverseBidderStrikeOutcome =
  | { status: 'not_found' }
  | { status: 'already_reversed' }
  | { status: 'reversed'; activeCount: number; unbanned: boolean };

type LockedBidder = { banned_at: Date | null; ban_expires_at: Date | null; ban_reason: string | null };

@Injectable()
export class ReverseBidderStrikeUsecaseDb {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: BidderStrikeConfig,
  ) {}

  reverse(input: ReverseBidderStrikeDbInput): Promise<ReverseBidderStrikeOutcome> {
    return this.prisma.$transaction(async (tx): Promise<ReverseBidderStrikeOutcome> => {
      const strike = await tx.bidderStrike.findUnique({
        where: { id: input.strikeId },
        select: { bidderId: true, createdAt: true },
      });

      if (strike === null) {
        return { status: 'not_found' };
      }

      const locked = await tx.$queryRaw<LockedBidder[]>`
        SELECT "banned_at", "ban_expires_at", "ban_reason" FROM "bidders" WHERE "id" = ${strike.bidderId} FOR UPDATE
      `;
      const reversed = await tx.bidderStrike.updateMany({
        where: { id: input.strikeId, reversedAt: null },
        data: { reversedAt: input.at, reversedBy: input.staffId },
      });

      if (reversed.count !== 1) {
        return { status: 'already_reversed' };
      }

      const activeCount = await tx.bidderStrike.count({
        where: activeStrikeWhere(bidderId(strike.bidderId), input.at, this.policy),
      });
      const strikeWasActive = strike.createdAt > strikeCutoff(input.at, this.policy);
      const unbanned =
        strikeWasActive &&
        locked.length === 1 &&
        isBidderBanned({ bannedAt: locked[0].banned_at, banExpiresAt: locked[0].ban_expires_at }, input.at) &&
        locked[0].ban_reason === BAN_REASON_STRIKE_LIMIT &&
        activeCount < this.policy.tempBanThreshold;

      if (unbanned) {
        await tx.bidder.update({
          where: { id: strike.bidderId },
          data: { bannedAt: null, banExpiresAt: null, banReason: null },
        });
      }

      return { status: 'reversed', activeCount, unbanned };
    });
  }
}

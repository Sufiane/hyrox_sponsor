import { Injectable } from '@nestjs/common';
import type { BidderId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { isBidderBanned } from '../../bidder-strike.policy';

export type UnbanBidderDbInput = {
  bidderId: BidderId;
  at: Date;
};

export type UnbanBidderOutcome = { status: 'not_found' } | { status: 'not_banned' } | { status: 'unbanned' };

type LockedBan = { banned_at: Date | null; ban_expires_at: Date | null };

@Injectable()
export class UnbanBidderUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  unban(input: UnbanBidderDbInput): Promise<UnbanBidderOutcome> {
    return this.prisma.$transaction(async (tx): Promise<UnbanBidderOutcome> => {
      const locked = await tx.$queryRaw<LockedBan[]>`
        SELECT "banned_at", "ban_expires_at" FROM "bidders" WHERE "id" = ${input.bidderId} FOR UPDATE
      `;

      if (locked.length === 0) {
        return { status: 'not_found' };
      }

      const ban = { bannedAt: locked[0].banned_at, banExpiresAt: locked[0].ban_expires_at };

      if (!isBidderBanned(ban, input.at)) {
        return { status: 'not_banned' };
      }

      await tx.bidder.update({
        where: { id: input.bidderId },
        data: { bannedAt: null, banExpiresAt: null, banReason: null },
      });

      return { status: 'unbanned' };
    });
  }
}

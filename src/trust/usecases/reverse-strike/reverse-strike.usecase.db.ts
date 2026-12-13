import { Injectable } from '@nestjs/common';
import type { StaffId, StrikeId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';
import { BAN_REASON_STRIKE_LIMIT, shouldBan } from '../../strike-policy';
import { ACTIVE_STRIKE_FILTER } from '../../strike.db';

export type ReverseStrikeDbInput = {
  strikeId: StrikeId;
  staffId: StaffId;
  at: Date;
};

export type ReverseOutcome =
  | { status: 'not_found' }
  | { status: 'already_reversed' }
  | { status: 'reversed'; activeCount: number; unbanned: boolean };

type LockedAthlete = { is_banned: boolean; ban_reason: string | null };

@Injectable()
export class ReverseStrikeUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  reverse(input: ReverseStrikeDbInput): Promise<ReverseOutcome> {
    return this.prisma.$transaction(async (tx): Promise<ReverseOutcome> => {
      const strike = await tx.strike.findUnique({ where: { id: input.strikeId }, select: { athleteId: true } });

      if (strike === null) {
        return { status: 'not_found' };
      }

      const locked = await tx.$queryRaw<LockedAthlete[]>`
        SELECT "is_banned", "ban_reason" FROM "athletes" WHERE "id" = ${strike.athleteId} FOR UPDATE
      `;
      const reversed = await tx.strike.updateMany({
        where: { id: input.strikeId, reversedAt: null },
        data: { excludedFromCount: true, reversedAt: input.at, reversedBy: input.staffId },
      });

      if (reversed.count !== 1) {
        return { status: 'already_reversed' };
      }

      const activeCount = await tx.strike.count({ where: { athleteId: strike.athleteId, ...ACTIVE_STRIKE_FILTER } });
      const unbanned =
        locked.length === 1 &&
        locked[0].is_banned &&
        locked[0].ban_reason === BAN_REASON_STRIKE_LIMIT &&
        !shouldBan(activeCount);

      await tx.athlete.update({
        where: { id: strike.athleteId },
        data: unbanned
          ? { strikeCount: activeCount, isBanned: false, bannedAt: null, banReason: null }
          : { strikeCount: activeCount },
      });

      return { status: 'reversed', activeCount, unbanned };
    });
  }
}

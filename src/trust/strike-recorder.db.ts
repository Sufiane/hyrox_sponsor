import type { Prisma } from '@prisma/client';
import type { AthleteId, AuctionId } from '../common/ids';
import type { StrikeReason } from '../common/strike-reason';
import { BAN_REASON_STRIKE_LIMIT, shouldBan } from './strike-policy';
import { ACTIVE_STRIKE_FILTER } from './strike.db';

export type RecordStrikeInput = {
  athleteId: AthleteId;
  auctionId: AuctionId;
  reason: StrikeReason;
};

export type RecordStrikeResult = {
  recorded: boolean;
  activeCount: number;
  newlyBanned: boolean;
  bannedAt: Date | null;
};

export async function recordStrike(
  tx: Prisma.TransactionClient,
  input: RecordStrikeInput,
): Promise<RecordStrikeResult> {
  const locked = await tx.$queryRaw<Array<{ id: string; is_banned: boolean }>>`
    SELECT "id", "is_banned" FROM "athletes" WHERE "id" = ${input.athleteId} FOR UPDATE
  `;

  if (locked.length === 0) {
    throw new Error('athlete_not_found');
  }

  const inserted = await tx.strike.createMany({
    data: [{ athleteId: input.athleteId, reason: input.reason, triggeringAuctionId: input.auctionId }],
    skipDuplicates: true,
  });
  const activeCount = await tx.strike.count({ where: { athleteId: input.athleteId, ...ACTIVE_STRIKE_FILTER } });

  if (inserted.count === 0) {
    return { recorded: false, activeCount, newlyBanned: false, bannedAt: null };
  }

  const newlyBanned = shouldBan(activeCount) && !locked[0].is_banned;
  const now = new Date();

  await tx.athlete.update({
    where: { id: input.athleteId },
    data: newlyBanned
      ? { strikeCount: activeCount, isBanned: true, bannedAt: now, banReason: BAN_REASON_STRIKE_LIMIT }
      : { strikeCount: activeCount },
  });

  if (newlyBanned) {
    await tx.refreshToken.updateMany({
      where: { athleteId: input.athleteId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  return { recorded: true, activeCount, newlyBanned, bannedAt: newlyBanned ? now : null };
}

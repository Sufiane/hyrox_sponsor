import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { auctionId, strikeId, type AthleteId, type AuctionId, type StrikeId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';

export const ACTIVE_STRIKE_FILTER: Prisma.StrikeWhereInput = {
  OR: [{ excludedFromCount: null }, { excludedFromCount: false }],
};

export type StrikeListItem = {
  id: StrikeId;
  reason: string;
  auctionId: AuctionId | null;
  createdAt: Date;
  reversedAt: Date | null;
};

export type AthleteBanSummary = {
  isBanned: boolean;
  bannedAt: Date | null;
  banReason: string | null;
};

@Injectable()
export class StrikeDb {
  constructor(private readonly prisma: PrismaService) {}

  countActiveByAthlete(athleteId: AthleteId): Promise<number> {
    return this.prisma.strike.count({
      where: { athleteId, ...ACTIVE_STRIKE_FILTER },
    });
  }

  async findByAthlete(athleteId: AthleteId): Promise<StrikeListItem[]> {
    const rows = await this.prisma.strike.findMany({
      where: { athleteId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, reason: true, triggeringAuctionId: true, createdAt: true, reversedAt: true },
    });

    return rows.map((row) => ({
      id: strikeId(row.id),
      reason: row.reason,
      auctionId: row.triggeringAuctionId === null ? null : auctionId(row.triggeringAuctionId),
      createdAt: row.createdAt,
      reversedAt: row.reversedAt,
    }));
  }

  findAthleteSummary(athleteId: AthleteId): Promise<AthleteBanSummary | null> {
    return this.prisma.athlete.findUnique({
      where: { id: athleteId },
      select: { isBanned: true, bannedAt: true, banReason: true },
    });
  }
}

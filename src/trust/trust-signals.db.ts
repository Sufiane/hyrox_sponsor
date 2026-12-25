import { Injectable } from '@nestjs/common';
import { athleteId as toAthleteId, type AthleteId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_STRIKE_FILTER } from './strike.db';
import type { TrustSignals } from './trust-score-policy';

@Injectable()
export class TrustSignalsDb {
  constructor(private readonly prisma: PrismaService) {}

  async loadSignals(athleteId: AthleteId): Promise<TrustSignals | null> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { id: athleteId },
      select: { isBanned: true },
    });

    if (athlete == null) {
      return null;
    }

    const [verifiedEntries, verifiedResults, completedSponsorships, activeStrikes] = await Promise.all([
      this.prisma.raceEntry.count({ where: { athleteId, verificationStatus: 'VERIFIED' } }),
      this.prisma.raceResult.count({ where: { status: 'VERIFIED', raceEntry: { athleteId } } }),
      this.prisma.auction.count({ where: { outcome: 'COMPLETED', raceEntry: { athleteId } } }),
      this.prisma.strike.count({ where: { athleteId, ...ACTIVE_STRIKE_FILTER } }),
    ]);

    return {
      isBanned: athlete.isBanned,
      verifiedEntries,
      verifiedResults,
      completedSponsorships,
      activeStrikes,
    };
  }

  async loadSignalsBatch(athleteIds: AthleteId[]): Promise<Map<AthleteId, TrustSignals>> {
    const signals = new Map<AthleteId, TrustSignals>();

    if (athleteIds.length === 0) {
      return signals;
    }

    const rows = await this.prisma.athlete.findMany({
      where: { id: { in: athleteIds } },
      select: {
        id: true,
        isBanned: true,
        raceEntries: {
          select: {
            verificationStatus: true,
            raceResult: { select: { status: true } },
            auctions: { where: { outcome: 'COMPLETED' }, select: { id: true } },
          },
        },
        strikes: { where: ACTIVE_STRIKE_FILTER, select: { id: true } },
      },
    });

    for (const row of rows) {
      signals.set(toAthleteId(row.id), {
        isBanned: row.isBanned,
        verifiedEntries: row.raceEntries.filter((entry) => entry.verificationStatus === 'VERIFIED').length,
        verifiedResults: row.raceEntries.filter((entry) => entry.raceResult?.status === 'VERIFIED').length,
        completedSponsorships: row.raceEntries.reduce((total, entry) => total + entry.auctions.length, 0),
        activeStrikes: row.strikes.length,
      });
    }

    return signals;
  }
}

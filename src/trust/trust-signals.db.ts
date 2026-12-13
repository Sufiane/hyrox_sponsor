import { Injectable } from '@nestjs/common';
import type { AthleteId } from '../common/ids';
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
}

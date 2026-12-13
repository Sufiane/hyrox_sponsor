import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AthleteId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';

export const ACTIVE_STRIKE_FILTER: Prisma.StrikeWhereInput = {
  OR: [{ excludedFromCount: null }, { excludedFromCount: false }],
};

@Injectable()
export class StrikeDb {
  constructor(private readonly prisma: PrismaService) {}

  countActiveByAthlete(athleteId: AthleteId): Promise<number> {
    return this.prisma.strike.count({
      where: { athleteId, ...ACTIVE_STRIKE_FILTER },
    });
  }
}

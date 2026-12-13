import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId, StaffId, StrikeId } from '../common/ids';
import { StrikeDb, type StrikeListItem } from './strike.db';
import { ReverseStrikeUsecase } from './usecases/reverse-strike/reverse-strike.usecase';

export type AthleteStrikeList = {
  strikes: StrikeListItem[];
  activeCount: number;
  isBanned: boolean;
  bannedAt: Date | null;
  banReason: string | null;
};

@Injectable()
export class TrustService {
  private readonly logger = new Logger(TrustService.name);

  constructor(
    private readonly strikeDb: StrikeDb,
    private readonly reverseStrikeUsecase: ReverseStrikeUsecase,
  ) {}

  async getActiveStrikeCount(athleteId: AthleteId): Promise<number> {
    return this.strikeDb.countActiveByAthlete(athleteId);
  }

  async listStrikes(athleteId: AthleteId): Promise<AthleteStrikeList> {
    const summary = await this.strikeDb.findAthleteSummary(athleteId);

    if (summary === null) {
      this.logger.warn(`Athlete ${athleteId} not found when listing strikes`);

      throw new NotFoundError('athlete_not_found');
    }

    const [strikes, activeCount] = await Promise.all([
      this.strikeDb.findByAthlete(athleteId),
      this.strikeDb.countActiveByAthlete(athleteId),
    ]);

    return {
      strikes,
      activeCount,
      isBanned: summary.isBanned,
      bannedAt: summary.bannedAt,
      banReason: summary.banReason,
    };
  }

  reverseStrike(strikeId: StrikeId, staffId: StaffId): Promise<void> {
    return this.reverseStrikeUsecase.execute({ strikeId, staffId });
  }
}

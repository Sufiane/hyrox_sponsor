import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import type { AthleteTrust } from './dto/athlete-trust-response';
import { bandFor, computeTrustScore } from './trust-score-policy';
import { TrustSignalsDb } from './trust-signals.db';

@Injectable()
export class TrustScoreService {
  private readonly logger = new Logger(TrustScoreService.name);

  constructor(private readonly signalsDb: TrustSignalsDb) {}

  async getForAthlete(athleteId: AthleteId): Promise<AthleteTrust> {
    const signals = await this.signalsDb.loadSignals(athleteId);

    if (signals == null) {
      this.logger.warn(`Athlete ${athleteId} not found when computing trust score`);

      throw new NotFoundError('athlete_not_found');
    }

    const breakdown = computeTrustScore(signals);

    return {
      score: breakdown.score,
      band: bandFor(breakdown.score),
      banned: signals.isBanned,
      baseScore: breakdown.baseScore,
      factors: breakdown.factors,
    };
  }
}

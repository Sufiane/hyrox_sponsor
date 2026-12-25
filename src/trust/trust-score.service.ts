import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import type { AthleteTrust } from './dto/athlete-trust-response';
import type { PublicAthleteTrust } from './dto/public-athlete-trust-response';
import { bandFor, computeTrustScore } from './trust-score-policy';
import { TrustSignalsDb } from './trust-signals.db';

@Injectable()
export class TrustScoreService {
  private readonly logger = new Logger(TrustScoreService.name);

  constructor(private readonly signalsDb: TrustSignalsDb) {}

  getForAthlete(athleteId: AthleteId): Promise<AthleteTrust> {
    return this.compute(athleteId);
  }

  async getPublicForAthlete(athleteId: AthleteId): Promise<PublicAthleteTrust> {
    const trust = await this.compute(athleteId);

    return { score: trust.score, band: trust.band };
  }

  async getPublicForAthletes(athleteIds: AthleteId[]): Promise<Map<AthleteId, PublicAthleteTrust>> {
    const signals = await this.signalsDb.loadSignalsBatch(athleteIds);
    const trust = new Map<AthleteId, PublicAthleteTrust>();

    for (const [id, athleteSignals] of signals) {
      const breakdown = computeTrustScore(athleteSignals);

      trust.set(id, { score: breakdown.score, band: bandFor(breakdown.score) });
    }

    return trust;
  }

  private async compute(athleteId: AthleteId): Promise<AthleteTrust> {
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

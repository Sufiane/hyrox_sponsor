import type { TrustScore } from '../../common/trust-score';
import type { TrustBand, TrustFactor } from '../trust-score-policy';

export type AthleteTrust = {
  score: TrustScore;
  band: TrustBand;
  banned: boolean;
  baseScore: number;
  factors: TrustFactor[];
};

import type { TrustScore } from '../../common/trust-score';
import type { TrustBand } from '../trust-score-policy';

export type PublicAthleteTrust = {
  score: TrustScore;
  band: TrustBand;
};

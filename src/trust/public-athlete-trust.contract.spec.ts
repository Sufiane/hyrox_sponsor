import { mockDeep } from 'vitest-mock-extended';
import { athleteId } from '../common/ids';
import { PublicAthleteTrustController } from './public-athlete-trust.controller';
import { TrustScoreService } from './trust-score.service';
import { TrustSignalsDb } from './trust-signals.db';

describe('public athlete trust contract', () => {
  it('exposes exactly score and band', async () => {
    const db = mockDeep<TrustSignalsDb>();
    const controller = new PublicAthleteTrustController(new TrustScoreService(db));

    db.loadSignals.mockResolvedValue({
      isBanned: false,
      verifiedEntries: 2,
      verifiedResults: 1,
      completedSponsorships: 1,
      activeStrikes: 1,
    });

    const result = await controller.get({ athleteId: athleteId('athlete-1') });

    expect(Object.keys(result).sort()).toEqual(['band', 'score']);
  });
});

import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError } from '../common/domain-error';
import { athleteId } from '../common/ids';
import { TrustScoreService } from './trust-score.service';
import { TrustSignalsDb } from './trust-signals.db';

describe('TrustScoreService', () => {
  const id = athleteId('athlete-1');
  let db: DeepMockProxy<TrustSignalsDb>;
  let service: TrustScoreService;

  beforeEach(() => {
    db = mockDeep<TrustSignalsDb>();
    service = new TrustScoreService(db);
  });

  describe('getForAthlete', () => {
    describe('when the athlete does not exist', () => {
      it('throws athlete_not_found', async () => {
        db.loadSignals.mockResolvedValue(null);

        await expect(service.getForAthlete(id)).rejects.toThrow(new NotFoundError('athlete_not_found'));
      });
    });

    describe('when the athlete has one verified entry and one strike', () => {
      it('returns score 35 in the building band with the breakdown', async () => {
        db.loadSignals.mockResolvedValue({
          isBanned: false,
          verifiedEntries: 1,
          verifiedResults: 0,
          completedSponsorships: 0,
          activeStrikes: 1,
        });

        await expect(service.getForAthlete(id)).resolves.toEqual({
          score: 35,
          band: 'building',
          banned: false,
          baseScore: 50,
          factors: [
            { code: 'verified_entries', count: 1, points: 5 },
            { code: 'verified_results', count: 0, points: 0 },
            { code: 'completed_sponsorships', count: 0, points: 0 },
            { code: 'active_strikes', count: 1, points: -20 },
          ],
        });
      });
    });

    describe('when the athlete is banned', () => {
      it('returns 0, band low and banned true', async () => {
        db.loadSignals.mockResolvedValue({
          isBanned: true,
          verifiedEntries: 3,
          verifiedResults: 0,
          completedSponsorships: 0,
          activeStrikes: 0,
        });

        await expect(service.getForAthlete(id)).resolves.toMatchObject({ score: 0, band: 'low', banned: true });
      });
    });
  });

  describe('getPublicForAthlete', () => {
    describe('when the athlete does not exist', () => {
      it('throws athlete_not_found', async () => {
        db.loadSignals.mockResolvedValue(null);

        await expect(service.getPublicForAthlete(id)).rejects.toThrow(new NotFoundError('athlete_not_found'));
      });
    });

    describe('when the athlete has strikes', () => {
      it('returns only score and band', async () => {
        db.loadSignals.mockResolvedValue({
          isBanned: false,
          verifiedEntries: 1,
          verifiedResults: 0,
          completedSponsorships: 0,
          activeStrikes: 1,
        });

        const result = await service.getPublicForAthlete(id);

        expect(Object.keys(result).sort()).toEqual(['band', 'score']);
        expect(result).toEqual({ score: 35, band: 'building' });
      });
    });

    describe('when the athlete is banned', () => {
      it('returns score 0 and band low', async () => {
        db.loadSignals.mockResolvedValue({
          isBanned: true,
          verifiedEntries: 3,
          verifiedResults: 0,
          completedSponsorships: 0,
          activeStrikes: 0,
        });

        await expect(service.getPublicForAthlete(id)).resolves.toEqual({ score: 0, band: 'low' });
      });
    });
  });
  describe('getPublicForAthletes', () => {
    describe('when ids are empty', () => {
      it('returns an empty map', async () => {
        db.loadSignalsBatch.mockResolvedValue(new Map());

        await expect(service.getPublicForAthletes([])).resolves.toEqual(new Map());
      });
    });

    describe('when signals exist for an athlete', () => {
      const signals = {
        isBanned: false,
        verifiedEntries: 2,
        verifiedResults: 1,
        completedSponsorships: 0,
        activeStrikes: 0,
      };

      beforeEach(() => {
        db.loadSignalsBatch.mockResolvedValue(new Map([[id, signals]]));
        db.loadSignals.mockResolvedValue(signals);
      });

      it('returns the public trust', async () => {
        const result = await service.getPublicForAthletes([id]);

        expect(result.get(id)).toEqual({ score: 65, band: 'good' });
      });

      it('equals the single athlete path', async () => {
        const result = await service.getPublicForAthletes([id]);

        expect(result.get(id)).toEqual(await service.getPublicForAthlete(id));
      });
    });

    describe('when an athlete has no signals', () => {
      beforeEach(() => {
        db.loadSignalsBatch.mockResolvedValue(new Map());
      });

      it('leaves the id out of the map', async () => {
        const result = await service.getPublicForAthletes([id]);

        expect(result.has(id)).toBe(false);
      });
    });
  });
});

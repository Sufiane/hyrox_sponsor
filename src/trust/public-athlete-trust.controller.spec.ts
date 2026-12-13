import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId as toAthleteId } from '../common/ids';
import { trustScore } from '../common/trust-score';
import type { PublicAthleteTrust } from './dto/public-athlete-trust-response';
import { PublicAthleteTrustController } from './public-athlete-trust.controller';
import { TrustScoreService } from './trust-score.service';

describe('PublicAthleteTrustController', () => {
  const athleteId = toAthleteId('athlete-1');
  let service: DeepMockProxy<TrustScoreService>;
  let controller: PublicAthleteTrustController;

  beforeEach(() => {
    service = mockDeep<TrustScoreService>();
    controller = new PublicAthleteTrustController(service);
  });

  describe('route metadata', () => {
    it('is mounted at public/athletes/:athleteId/trust', () => {
      expect(Reflect.getMetadata(PATH_METADATA, PublicAthleteTrustController)).toBe('public/athletes');
      expect(Reflect.getMetadata(PATH_METADATA, PublicAthleteTrustController.prototype.get)).toBe(':athleteId/trust');
      expect(Reflect.getMetadata(METHOD_METADATA, PublicAthleteTrustController.prototype.get)).toBe(0);
    });

    it('has no guards', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAthleteTrustController)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAthleteTrustController.prototype.get)).toBeUndefined();
    });

    it('sets a public Cache-Control header', () => {
      const headers = Reflect.getMetadata(HEADERS_METADATA, PublicAthleteTrustController.prototype.get) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'public, max-age=60' });
    });

    it('throttles to 30 requests per 60 seconds', () => {
      const handler = PublicAthleteTrustController.prototype.get;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(30);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('get', () => {
    it('passes the path athlete id to the service and returns its result', async () => {
      const trust: PublicAthleteTrust = { score: trustScore(50), band: 'building' };

      service.getPublicForAthlete.mockResolvedValue(trust);

      await expect(controller.get({ athleteId })).resolves.toEqual(trust);
      expect(service.getPublicForAthlete).toHaveBeenCalledWith(athleteId);
    });

    describe('when the service result carries extra fields', () => {
      it('returns only score and band', async () => {
        const leaky = { score: trustScore(50), band: 'building', banned: true, factors: [] };

        service.getPublicForAthlete.mockResolvedValue(leaky as PublicAthleteTrust);

        const result = await controller.get({ athleteId });

        expect(Object.keys(result).sort()).toEqual(['band', 'score']);
      });
    });
  });
});

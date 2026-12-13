import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { trustScore } from '../common/trust-score';
import { AthleteTrustController } from './athlete-trust.controller';
import type { AthleteTrust } from './dto/athlete-trust-response';
import { TrustScoreService } from './trust-score.service';

describe('AthleteTrustController', () => {
  const athleteId = 'athlete-1' as AthleteId;
  let service: DeepMockProxy<TrustScoreService>;
  let controller: AthleteTrustController;

  beforeEach(() => {
    service = mockDeep<TrustScoreService>();
    controller = new AthleteTrustController(service);
  });

  it('is guarded by JwtAuthGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AthleteTrustController)).toEqual([JwtAuthGuard]);
  });

  describe('get', () => {
    it('sets Cache-Control no-store', () => {
      const headers = Reflect.getMetadata(HEADERS_METADATA, AthleteTrustController.prototype.get) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    describe('when the athlete id is undefined', () => {
      it('throws UnauthorizedException', async () => {
        await expect(controller.get(undefined)).rejects.toThrow(UnauthorizedException);
      });
    });

    describe('when the athlete is authenticated', () => {
      it('returns the service result for the token athlete', async () => {
        const trust: AthleteTrust = {
          score: trustScore(50),
          band: 'building',
          banned: false,
          baseScore: 50,
          factors: [],
        };

        service.getForAthlete.mockResolvedValue(trust);

        await expect(controller.get(athleteId)).resolves.toBe(trust);
        expect(service.getForAthlete).toHaveBeenCalledWith(athleteId);
      });
    });
  });
});

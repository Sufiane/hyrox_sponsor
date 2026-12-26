import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId as toAthleteId } from '../common/ids';
import type { Cents } from '../common/money';
import type { TrustScore } from '../common/trust-score';
import type { PublicAthleteProfile } from './dto/public-athlete-profile-response';
import { PublicAthletesController } from './public-athletes.controller';
import { PublicAthletesService } from './public-athletes.service';

describe('PublicAthletesController', () => {
  const athleteId = toAthleteId('athlete-1');
  let service: DeepMockProxy<PublicAthletesService>;
  let controller: PublicAthletesController;

  beforeEach(() => {
    service = mockDeep<PublicAthletesService>();
    controller = new PublicAthletesController(service);
  });

  describe('route metadata', () => {
    it('is mounted at public/athletes/:athleteId', () => {
      expect(Reflect.getMetadata(PATH_METADATA, PublicAthletesController)).toBe('public/athletes');
      expect(Reflect.getMetadata(PATH_METADATA, PublicAthletesController.prototype.get)).toBe(':athleteId');
      expect(Reflect.getMetadata(METHOD_METADATA, PublicAthletesController.prototype.get)).toBe(0);
    });

    it('has no guards', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAthletesController)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAthletesController.prototype.get)).toBeUndefined();
    });

    it('sets a public Cache-Control header', () => {
      const headers = Reflect.getMetadata(HEADERS_METADATA, PublicAthletesController.prototype.get) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'public, max-age=60' });
    });

    it('throttles to 30 requests per 60 seconds', () => {
      const handler = PublicAthletesController.prototype.get;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(30);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('get', () => {
    it('passes the path athlete id to the service and returns its result', async () => {
      const profile: PublicAthleteProfile = {
        displayName: 'Sam K.',
        country: null,
        trust: { score: 65 as TrustScore, band: 'good' },
        lifetimeSponsorshipCents: 0 as Cents,
        entriesTruncated: false,
        entries: [],
      };

      service.getProfile.mockResolvedValue(profile);

      await expect(controller.get({ athleteId })).resolves.toEqual(profile);
      expect(service.getProfile).toHaveBeenCalledWith(athleteId);
    });
  });
});

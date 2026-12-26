import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { CountryCode } from '../common/country-code';
import type { AthleteId } from '../common/ids';
import { AthleteProfileController } from './athlete-profile.controller';
import { AthleteProfileService } from './athlete-profile.service';

type HeaderMetadata = { name: string; value: string }[];

describe('AthleteProfileController', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const settings = { country: 'ES' as CountryCode, countryPublic: true };
  let service: DeepMockProxy<AthleteProfileService>;
  let controller: AthleteProfileController;

  beforeEach(() => {
    service = mockDeep<AthleteProfileService>();
    controller = new AthleteProfileController(service);
  });

  it('is guarded by JwtAuthGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AthleteProfileController)).toEqual([JwtAuthGuard]);
  });

  describe('get', () => {
    it('sets Cache-Control no-store', () => {
      const headers = Reflect.getMetadata(HEADERS_METADATA, AthleteProfileController.prototype.get) as HeaderMetadata;

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    describe('when the athlete id is undefined', () => {
      it('throws UnauthorizedException', async () => {
        await expect(controller.get(undefined)).rejects.toThrow(UnauthorizedException);
      });
    });

    describe('when the athlete is authenticated', () => {
      it('returns the service result for the token athlete', async () => {
        service.get.mockResolvedValue(settings);

        await expect(controller.get(athleteId)).resolves.toBe(settings);
        expect(service.get).toHaveBeenCalledWith(athleteId);
      });
    });
  });

  describe('update', () => {
    it('sets Cache-Control no-store', () => {
      const headers = Reflect.getMetadata(
        HEADERS_METADATA,
        AthleteProfileController.prototype.update,
      ) as HeaderMetadata;

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    it('is throttled to 10 per minute', () => {
      const limit = Reflect.getMetadata('THROTTLER:LIMITdefault', AthleteProfileController.prototype.update) as number;
      const ttl = Reflect.getMetadata('THROTTLER:TTLdefault', AthleteProfileController.prototype.update) as number;

      expect(limit).toBe(10);
      expect(ttl).toBe(60_000);
    });

    describe('when the athlete id is undefined', () => {
      it('throws UnauthorizedException', async () => {
        await expect(controller.update(undefined, { country: 'ES' })).rejects.toThrow(UnauthorizedException);
        expect(service.update).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is authenticated', () => {
      it('delegates the body for the token athlete', async () => {
        service.update.mockResolvedValue(settings);

        await expect(controller.update(athleteId, { country: 'ES' })).resolves.toBe(settings);
        expect(service.update).toHaveBeenCalledWith(athleteId, { country: 'ES' });
      });
    });
  });
});

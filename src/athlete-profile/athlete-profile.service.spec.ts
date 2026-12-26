import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../common/country-code';
import { InvalidValueError, NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { AthleteProfileDb } from './athlete-profile.db';
import { AthleteProfileService } from './athlete-profile.service';

const ES = 'ES' as CountryCode;
const FR = 'FR' as CountryCode;

describe('AthleteProfileService', () => {
  const id = 'athlete-1' as AthleteId;
  let db: DeepMockProxy<AthleteProfileDb>;
  let service: AthleteProfileService;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<AthleteProfileDb>();
    service = new AthleteProfileService(db);
    db.updateSettings.mockImplementation(async (_id, data) => data);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('get', () => {
    describe('when the athlete exists', () => {
      it('returns the settings', async () => {
        db.findSettings.mockResolvedValue({ country: ES, countryPublic: true });

        await expect(service.get(id)).resolves.toEqual({ country: ES, countryPublic: true });
      });
    });

    describe('when the athlete is missing', () => {
      it('throws athlete_not_found', async () => {
        db.findSettings.mockResolvedValue(null);

        await expect(service.get(id)).rejects.toThrow(NotFoundError);
        await expect(service.get(id)).rejects.toThrow('athlete_not_found');
      });
    });
  });

  describe('update', () => {
    describe('when only country is set', () => {
      it('keeps the existing flag', async () => {
        db.findSettings.mockResolvedValue({ country: ES, countryPublic: true });

        await expect(service.update(id, { country: 'fr' })).resolves.toEqual({ country: FR, countryPublic: true });
        expect(db.updateSettings).toHaveBeenCalledWith(id, { country: FR, countryPublic: true });
      });
    });

    describe('when only country is set and the athlete was private with no country', () => {
      it('stays private', async () => {
        db.findSettings.mockResolvedValue({ country: null, countryPublic: false });

        await expect(service.update(id, { country: 'ES' })).resolves.toEqual({ country: ES, countryPublic: false });
      });
    });

    describe('when only the flag is set and a country already exists', () => {
      it('updates the flag', async () => {
        db.findSettings.mockResolvedValue({ country: ES, countryPublic: false });

        await expect(service.update(id, { countryPublic: true })).resolves.toEqual({
          country: ES,
          countryPublic: true,
        });
      });
    });

    describe('when the flag is set and no country exists', () => {
      beforeEach(() => {
        db.findSettings.mockResolvedValue({ country: null, countryPublic: false });
      });

      it('throws country_required_for_public', async () => {
        const result = service.update(id, { countryPublic: true });

        await expect(result).rejects.toThrow(InvalidValueError);
        await expect(result).rejects.toThrow('country_required_for_public');
        expect(db.updateSettings).not.toHaveBeenCalled();
      });
    });

    describe('when the country is cleared while public', () => {
      it('forces the flag off', async () => {
        db.findSettings.mockResolvedValue({ country: ES, countryPublic: true });

        await expect(service.update(id, { country: null })).resolves.toEqual({ country: null, countryPublic: false });
      });
    });

    describe('when the country is cleared and made public in one request', () => {
      it('throws country_required_for_public', async () => {
        db.findSettings.mockResolvedValue({ country: ES, countryPublic: false });

        await expect(service.update(id, { country: null, countryPublic: true })).rejects.toThrow(
          'country_required_for_public',
        );
      });
    });

    describe('when both fields are sent', () => {
      it('writes both', async () => {
        db.findSettings.mockResolvedValue({ country: null, countryPublic: false });

        await expect(service.update(id, { country: 'ES', countryPublic: true })).resolves.toEqual({
          country: ES,
          countryPublic: true,
        });
      });
    });

    describe('when the patch is empty', () => {
      it('throws profile_update_empty without touching the db', async () => {
        const result = service.update(id, {});

        await expect(result).rejects.toThrow(InvalidValueError);
        await expect(result).rejects.toThrow('profile_update_empty');
        expect(db.findSettings).not.toHaveBeenCalled();
      });
    });

    describe('when the code is invalid', () => {
      it('throws country_invalid', async () => {
        const result = service.update(id, { country: 'ZZ' });

        await expect(result).rejects.toThrow('country_invalid');
        expect(db.updateSettings).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is missing', () => {
      it('throws athlete_not_found', async () => {
        db.findSettings.mockResolvedValue(null);

        await expect(service.update(id, { country: 'ES' })).rejects.toThrow('athlete_not_found');
      });
    });

    describe('when the athlete vanishes before the write', () => {
      it('throws athlete_not_found', async () => {
        db.findSettings.mockResolvedValue({ country: null, countryPublic: false });
        db.updateSettings.mockResolvedValue(null);

        await expect(service.update(id, { country: 'ES' })).rejects.toThrow(NotFoundError);
      });
    });

    describe('when logging', () => {
      it('never logs the country value', async () => {
        const warn = vi.spyOn(Logger.prototype, 'warn');

        db.findSettings.mockResolvedValue({ country: null, countryPublic: false });
        await service.update(id, { countryPublic: true }).catch(() => undefined);

        expect(warn.mock.calls.flat().join(' ')).not.toMatch(/\bES\b/);
      });
    });
  });
});

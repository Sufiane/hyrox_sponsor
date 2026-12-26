import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../common/country-code';
import { NotFoundError } from '../common/domain-error';
import { athleteId, type RaceId } from '../common/ids';
import type { Cents } from '../common/money';
import type { Seconds } from '../common/seconds';
import type { TrustScore } from '../common/trust-score';
import { TrustScoreService } from '../trust/trust-score.service';
import type { ProfileEntryRecord, ProfileRecord } from './public-athletes.db';
import { PublicAthletesDb } from './public-athletes.db';
import { PublicAthletesService } from './public-athletes.service';

function entry(index: number): ProfileEntryRecord {
  return {
    raceId: `race-${index}` as RaceId,
    raceName: `Race ${index}`,
    location: 'Chicago',
    date: new Date(Date.UTC(2026, 8, 1)),
    timezone: 'America/Chicago',
    division: 'SINGLE_OPEN_MEN',
    result: { finishTimeSeconds: 4_321 as Seconds, verified: true },
  };
}

function record(entryCount: number): ProfileRecord {
  return {
    name: 'Sam Kowalski',
    country: null,
    lifetimeSponsorshipCents: 1_250_000 as Cents,
    entries: Array.from({ length: entryCount }, (_, index) => entry(index)),
  };
}

describe('PublicAthletesService', () => {
  const id = athleteId('athlete-1');
  let db: DeepMockProxy<PublicAthletesDb>;
  let trust: DeepMockProxy<TrustScoreService>;
  let service: PublicAthletesService;
  let warn: MockInstance;

  beforeEach(() => {
    db = mockDeep<PublicAthletesDb>();
    trust = mockDeep<TrustScoreService>();
    service = new PublicAthletesService(db, trust);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    trust.getPublicForAthlete.mockResolvedValue({ score: 65 as TrustScore, band: 'good' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getProfile', () => {
    describe('when the db returns null', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(null);
      });

      it('throws athlete_not_found', async () => {
        await expect(service.getProfile(id)).rejects.toThrow(new NotFoundError('athlete_not_found'));
      });

      it('logs a warning with the athlete id', async () => {
        await service.getProfile(id).catch(() => undefined);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('athlete-1'));
      });

      it('does not call the trust service', async () => {
        await service.getProfile(id).catch(() => undefined);

        expect(trust.getPublicForAthlete).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete has no verified entries', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(record(0));
      });

      it('throws athlete_not_found', async () => {
        await expect(service.getProfile(id)).rejects.toThrow(new NotFoundError('athlete_not_found'));
      });

      it('does not call the trust service', async () => {
        await service.getProfile(id).catch(() => undefined);

        expect(trust.getPublicForAthlete).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete has fewer than 51 entries', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(record(50));
      });

      it('returns every entry untruncated', async () => {
        const profile = await service.getProfile(id);

        expect(profile.entries).toHaveLength(50);
        expect(profile.entriesTruncated).toBe(false);
      });

      it('asks the db for one more than the cap', async () => {
        await service.getProfile(id);

        expect(db.findProfile).toHaveBeenCalledWith(id, 51);
      });
    });

    describe('when the athlete has 51 entries', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(record(51));
      });

      it('returns 50 entries and flags truncation', async () => {
        const profile = await service.getProfile(id);

        expect(profile.entries).toHaveLength(50);
        expect(profile.entriesTruncated).toBe(true);
      });
    });

    describe('when the athlete has a public country', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue({ ...record(1), country: 'ES' as CountryCode });
      });

      it('returns it', async () => {
        await expect(service.getProfile(id)).resolves.toMatchObject({ country: 'ES' });
      });
    });

    describe('when the athlete has no public country', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(record(1));
      });

      it('returns null', async () => {
        await expect(service.getProfile(id)).resolves.toMatchObject({ country: null });
      });
    });

    describe('when the athlete is public', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue(record(1));
      });

      it('masks the name', async () => {
        await expect(service.getProfile(id)).resolves.toMatchObject({ displayName: 'Sam K.' });
      });

      it('composes the public trust', async () => {
        await expect(service.getProfile(id)).resolves.toMatchObject({ trust: { score: 65, band: 'good' } });
        expect(trust.getPublicForAthlete).toHaveBeenCalledWith(id);
      });

      it('passes the lifetime total through', async () => {
        await expect(service.getProfile(id)).resolves.toMatchObject({ lifetimeSponsorshipCents: 1_250_000 });
      });
    });
  });
});

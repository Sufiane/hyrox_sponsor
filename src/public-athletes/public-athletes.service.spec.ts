import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../common/country-code';
import { NotFoundError } from '../common/domain-error';
import { athleteId, auctionId, raceEntryId, type RaceId } from '../common/ids';
import type { Cents } from '../common/money';
import type { Seconds } from '../common/seconds';
import type { TrustScore } from '../common/trust-score';
import { ZONE_ORDER } from '../zones/zone-order';
import { TrustScoreService } from '../trust/trust-score.service';
import type { ProfileEntryRecord, ProfileRecord } from './public-athletes.db';
import { PublicAthletesDb } from './public-athletes.db';
import { PublicAthletesService } from './public-athletes.service';

function entry(index: number): ProfileEntryRecord {
  return {
    raceEntryId: raceEntryId(`entry-${index}`),
    raceId: `race-${index}` as RaceId,
    raceName: `Race ${index}`,
    location: 'Chicago',
    date: new Date(Date.UTC(2026, 8, 1)),
    timezone: 'America/Chicago',
    division: 'SINGLE_OPEN_MEN',
    result: { finishTimeSeconds: 4_321 as Seconds, verified: true },
    auctions: null,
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

const NOW = new Date('2026-12-01T00:00:00Z');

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
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    trust.getPublicForAthlete.mockResolvedValue({ score: 65 as TrustScore, band: 'good' });
  });

  afterEach(() => {
    vi.useRealTimers();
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

        expect(db.findProfile).toHaveBeenCalledWith(id, 51, NOW);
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

    describe('when an entry is upcoming', () => {
      beforeEach(() => {
        const upcoming: ProfileEntryRecord = {
          ...entry(0),
          result: null,
          auctions: [
            {
              auctionId: auctionId('auction-1'),
              zone: 'RIGHT_PEC',
              status: 'OPEN',
              outcome: 'PENDING',
              hasLeader: true,
            },
          ],
        };

        db.findProfile.mockResolvedValue({ ...record(0), entries: [upcoming, entry(1)] });
      });

      it('returns nine ordered zones', async () => {
        const profile = await service.getProfile(id);

        expect(profile.entries[0].zones?.map((item) => item.zone)).toEqual([...ZONE_ORDER]);
        expect(profile.entries[0].zones?.find((item) => item.zone === 'RIGHT_PEC')?.state).toBe('held');
        expect(profile.entries[0].zones?.find((item) => item.zone === 'RIGHT_PEC')?.auctionId).toBe('auction-1');
        expect(profile.entries[0].zones?.find((item) => item.zone === 'LEFT_PEC')?.auctionId).toBeNull();
      });

      it('strips the entry id and raw auction rows', async () => {
        const profile = await service.getProfile(id);

        expect(Object.keys(profile.entries[0])).not.toContain('raceEntryId');
        expect(Object.keys(profile.entries[0])).not.toContain('auctions');
      });

      it('returns null zones for past entries', async () => {
        const profile = await service.getProfile(id);

        expect(profile.entries[1].zones).toBeNull();
      });
    });

    describe('when an upcoming entry has no auction rows', () => {
      beforeEach(() => {
        db.findProfile.mockResolvedValue({ ...record(0), entries: [{ ...entry(0), auctions: [] }] });
      });

      it('returns nine available zones', async () => {
        const profile = await service.getProfile(id);

        expect(profile.entries[0].zones).toHaveLength(9);
        expect(profile.entries[0].zones?.every((item) => item.state === 'available')).toBe(true);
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

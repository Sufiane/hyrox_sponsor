import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../../common/country-code';
import { athleteId, raceId } from '../../common/ids';
import { cents } from '../../common/money';
import type { TrustScore } from '../../common/trust-score';
import { TrustScoreService } from '../../trust/trust-score.service';
import { decodeSearchCursor, encodeSearchCursor } from './athlete-search-cursor';
import { AthleteSearchDb, type AthleteSearchRecord } from './athlete-search.db';
import { AthleteSearchService } from './athlete-search.service';
import { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';

function record(index: number, name = `Person ${index} Test`): AthleteSearchRecord {
  return {
    id: athleteId(`a${index}`),
    name,
    country: null,
    lifetimeSponsorshipCents: cents(index * 100),
    upcomingRaceCount: index,
    hasOpenAuctions: index % 2 === 0,
    nextRaceDate: null,
    trustScore: null,
    finishTimeSeconds: null,
  };
}

function query(overrides: Partial<AthleteSearchQueryDto> = {}): AthleteSearchQueryDto {
  return Object.assign(new AthleteSearchQueryDto(), { sort: 'name', limit: 2 }, overrides);
}

describe('AthleteSearchService', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  let db: DeepMockProxy<AthleteSearchDb>;
  let trust: DeepMockProxy<TrustScoreService>;
  let service: AthleteSearchService;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<AthleteSearchDb>();
    trust = mockDeep<TrustScoreService>();
    service = new AthleteSearchService(db, trust);
    trust.getPublicForAthletes.mockImplementation((ids) =>
      Promise.resolve(new Map(ids.map((id) => [id, { score: 65 as TrustScore, band: 'good' as const }]))),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  describe('when more rows than the limit come back', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([record(1), record(2), record(3)]);
    });

    it('returns limit items', async () => {
      const page = await service.search(query());

      expect(page.items.map((item) => item.id)).toEqual(['a1', 'a2']);
    });

    it('asks the db for limit plus one', async () => {
      await service.search(query());

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ take: 3 }));
    });

    it('builds a name cursor from the last returned row', async () => {
      const page = await service.search(query());

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({
        sort: 'name',
        dir: 'asc',
        value: 'Person 2 Test',
        id: 'a2',
      });
    });

    it('builds a sponsored cursor from the last returned row', async () => {
      const page = await service.search(query({ sort: 'sponsored' }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({
        sort: 'sponsored',
        dir: 'desc',
        value: 200,
        id: 'a2',
      });
    });
  });

  describe('when rows are at most the limit', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([record(1), record(2)]);
    });

    it('returns a null cursor', async () => {
      const page = await service.search(query());

      expect(page.nextCursor).toBeNull();
    });
  });

  describe('when composing items', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([record(2, 'Sam Kowalski')]);
    });

    it('masks the name and adds trust', async () => {
      const page = await service.search(query());

      expect(page.items).toEqual([
        {
          id: 'a2',
          displayName: 'Sam K.',
          country: null,
          trust: { score: 65, band: 'good' },
          lifetimeSponsorshipCents: 200,
          upcomingRaceCount: 2,
          hasOpenAuctions: true,
        },
      ]);
    });
  });

  describe('when the query has a full name', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes every token to the db', async () => {
      await service.search(query({ q: 'Sam Kowalski' }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: {
            term: { tokens: ['Sam', 'Kowalski'] },
            raceId: null,
            division: null,
            gender: null,
            raceWithinDays: null,
            openOnly: false,
            trustBand: null,
            country: null,
            now,
          },
        }),
      );
    });
  });

  describe('when filters are set', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes them to the db', async () => {
      await service.search(query({ division: 'RELAY_MEN', gender: 'men', raceWithinDays: 90, hasOpenAuctions: true }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: expect.objectContaining({
            division: 'RELAY_MEN',
            gender: 'men',
            raceWithinDays: 90,
            openOnly: true,
          }),
        }),
      );
    });
  });

  describe('when trustBand is omitted', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes null to the db', async () => {
      await service.search(query());

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({ filters: expect.objectContaining({ trustBand: null }) }),
      );
    });
  });

  describe('when a country filter is given', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes the normalised branded code to the db', async () => {
      await service.search(query({ country: ' es ' }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({ filters: expect.objectContaining({ country: 'ES' }) }),
      );
    });
  });

  describe.each(['low', 'building', 'good', 'excellent'])('when trustBand is %s', (band) => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes it to the db', async () => {
      await service.search(query({ trustBand: band }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({ filters: expect.objectContaining({ trustBand: band }) }),
      );
    });
  });

  describe('when trustBand is unknown', () => {
    it('rejects with trust_band_invalid and warns without querying', async () => {
      await expect(service.search(query({ trustBand: 'elite' }))).rejects.toThrow('trust_band_invalid');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when the country filter is invalid', () => {
    it('rejects with country_invalid without querying', async () => {
      await expect(service.search(query({ country: 'ZZ' }))).rejects.toThrow('country_invalid');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when a row has a public country', () => {
    it('carries it on the item', async () => {
      db.searchAthletes.mockResolvedValue([{ ...record(1), country: 'ES' as CountryCode }]);

      const page = await service.search(query());

      expect(page.items[0].country).toBe('ES');
    });
  });

  describe('when q is invalid', () => {
    it('rejects with search_query_invalid without querying', async () => {
      await expect(service.search(query({ q: '100%' }))).rejects.toThrow('search_query_invalid');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when the cursor sort differs from the requested sort', () => {
    it('rejects with cursor_invalid', async () => {
      const cursor = encodeSearchCursor({ sort: 'sponsored', dir: 'asc', value: 5, id: athleteId('a1') });

      await expect(service.search(query({ cursor }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the cursor dir differs from the requested dir', () => {
    it('rejects with cursor_invalid for an explicit dir', async () => {
      const cursor = encodeSearchCursor({ sort: 'name', dir: 'desc', value: 'Sam', id: athleteId('a1') });

      await expect(service.search(query({ cursor }))).rejects.toThrow('cursor_invalid');
    });

    it('rejects with cursor_invalid against the default dir', async () => {
      const cursor = encodeSearchCursor({ sort: 'sponsored', dir: 'asc', value: 5, id: athleteId('a1') });

      await expect(service.search(query({ sort: 'sponsored', cursor }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when dir is omitted', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it.each([
      ['name', 'asc'],
      ['sponsored', 'desc'],
      ['soonest', 'asc'],
      ['trust', 'desc'],
      ['finish', 'asc'],
    ] as const)('defaults %s to %s', async (sort, dir) => {
      await service.search(query({ sort, raceId: raceId('race-1') }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ dir }));
    });
  });

  describe('when dir is explicit', () => {
    it('passes it to the db', async () => {
      db.searchAthletes.mockResolvedValue([]);

      await service.search(query({ sort: 'name', dir: 'desc' }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ dir: 'desc' }));
    });
  });

  describe('when sort is omitted', () => {
    it('defaults to name ascending', async () => {
      db.searchAthletes.mockResolvedValue([]);

      await service.search(query({ sort: undefined }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ sort: 'name', dir: 'asc' }));
    });
  });

  describe('when sort is unknown', () => {
    it('rejects with sort_invalid without querying', async () => {
      await expect(service.search(query({ sort: 'bogus' }))).rejects.toThrow('sort_invalid');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when dir is unknown', () => {
    it('rejects with dir_invalid without querying', async () => {
      await expect(service.search(query({ dir: 'up' }))).rejects.toThrow('dir_invalid');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when sorting by finish without a race', () => {
    it('rejects with race_required_for_finish_sort without querying', async () => {
      await expect(service.search(query({ sort: 'finish' }))).rejects.toThrow('race_required_for_finish_sort');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when sorting by trust', () => {
    it('builds a cursor from the last trust score', async () => {
      db.searchAthletes.mockResolvedValue([
        { ...record(1), trustScore: 80 },
        { ...record(2), trustScore: 65 },
        { ...record(3), trustScore: 40 },
      ]);

      const page = await service.search(query({ sort: 'trust' }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({ sort: 'trust', dir: 'desc', value: 65, id: 'a2' });
    });
  });

  describe('when sorting by finish with a race', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([
        { ...record(1), finishTimeSeconds: 3_600 },
        { ...record(2), finishTimeSeconds: null },
        record(3),
      ]);
    });

    it('builds a null cursor value when the last row has no result', async () => {
      const page = await service.search(query({ sort: 'finish', raceId: raceId('race-1') }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({ sort: 'finish', dir: 'asc', value: null, id: 'a2' });
    });

    it('builds a seconds cursor value when the last row has a result', async () => {
      const page = await service.search(query({ sort: 'finish', raceId: raceId('race-1'), limit: 1 }));

      expect(decodeSearchCursor(page.nextCursor ?? '').value).toBe(3_600);
    });
  });

  describe('when sorting by soonest', () => {
    it('builds a cursor from the last next race date', async () => {
      db.searchAthletes.mockResolvedValue([
        { ...record(1), nextRaceDate: new Date('2026-12-30T08:00:00Z') },
        { ...record(2), nextRaceDate: new Date('2027-01-02T08:00:00Z') },
        { ...record(3), nextRaceDate: null },
      ]);

      const page = await service.search(query({ sort: 'soonest' }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({
        sort: 'soonest',
        dir: 'asc',
        value: '2027-01-02T08:00:00.000Z',
        id: 'a2',
      });
    });

    it('builds a null cursor value when the last row has no upcoming race', async () => {
      db.searchAthletes.mockResolvedValue([record(1), record(2), record(3)]);

      const page = await service.search(query({ sort: 'soonest' }));

      expect(decodeSearchCursor(page.nextCursor ?? '').value).toBeNull();
    });
  });

  describe('when the cursor is malformed', () => {
    it('rejects with cursor_invalid', async () => {
      await expect(service.search(query({ cursor: 'garbage' }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the cursor is valid', () => {
    it('passes it to the db', async () => {
      const after = { sort: 'name' as const, dir: 'asc' as const, value: 'Sam', id: athleteId('a1') };

      db.searchAthletes.mockResolvedValue([]);

      await service.search(query({ cursor: encodeSearchCursor(after) }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ after }));
    });
  });

  describe('when trust is missing for a row', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([record(1), record(2)]);
      trust.getPublicForAthletes.mockResolvedValue(
        new Map([[athleteId('a2'), { score: 50 as TrustScore, band: 'building' }]]),
      );
    });

    it('skips the row and warns', async () => {
      const page = await service.search(query());

      expect(page.items.map((item) => item.id)).toEqual(['a2']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('a1'));
    });
  });
});

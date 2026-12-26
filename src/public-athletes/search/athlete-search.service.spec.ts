import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../../common/ids';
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
    lifetimeSponsorshipCents: cents(index * 100),
    upcomingRaceCount: index,
    hasOpenAuctions: index % 2 === 0,
    nextRaceDate: null,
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
        order: 'asc',
        value: 'Person 2 Test',
        id: 'a2',
      });
    });

    it('builds a sponsored cursor from the last returned row', async () => {
      const page = await service.search(query({ sort: 'sponsored' }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({
        sort: 'sponsored',
        order: 'desc',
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

  describe('when q is invalid', () => {
    it('rejects with search_query_invalid without querying', async () => {
      await expect(service.search(query({ q: '100%' }))).rejects.toThrow('search_query_invalid');
      expect(db.searchAthletes).not.toHaveBeenCalled();
    });
  });

  describe('when the cursor sort differs from the requested sort', () => {
    it('rejects with cursor_invalid', async () => {
      const cursor = encodeSearchCursor({ sort: 'sponsored', order: 'asc', value: 5, id: athleteId('a1') });

      await expect(service.search(query({ cursor }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the cursor order differs from the requested order', () => {
    it('rejects with cursor_invalid for an explicit order', async () => {
      const cursor = encodeSearchCursor({ sort: 'name', order: 'desc', value: 'Sam', id: athleteId('a1') });

      await expect(service.search(query({ cursor }))).rejects.toThrow('cursor_invalid');
    });

    it('rejects with cursor_invalid against the default order', async () => {
      const cursor = encodeSearchCursor({ sort: 'sponsored', order: 'asc', value: 5, id: athleteId('a1') });

      await expect(service.search(query({ sort: 'sponsored', cursor }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the order is omitted', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it.each([
      ['name', 'asc'],
      ['sponsored', 'desc'],
      ['soonest', 'asc'],
    ] as const)('defaults %s to %s', async (sort, order) => {
      await service.search(query({ sort }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ order }));
    });
  });

  describe('when the order is explicit', () => {
    it('passes it to the db', async () => {
      db.searchAthletes.mockResolvedValue([]);

      await service.search(query({ sort: 'name', order: 'desc' }));

      expect(db.searchAthletes).toHaveBeenCalledWith(expect.objectContaining({ order: 'desc' }));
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
        order: 'asc',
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
      const after = { sort: 'name' as const, order: 'asc' as const, value: 'Sam', id: athleteId('a1') };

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

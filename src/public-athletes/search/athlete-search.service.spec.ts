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

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({ sort: 'name', value: 'Person 2 Test', id: 'a2' });
    });

    it('builds a sponsored cursor from the last returned row', async () => {
      const page = await service.search(query({ sort: 'sponsored' }));

      expect(decodeSearchCursor(page.nextCursor ?? '')).toEqual({ sort: 'sponsored', value: 200, id: 'a2' });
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

  describe('when the query has a surname', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes only the first name and the surname initial', async () => {
      await service.search(query({ q: 'Sam Kowalski' }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: { term: { first: 'Sam', lastInitial: 'K' }, raceId: null, division: null, openOnly: false, now },
        }),
      );
    });
  });

  describe('when filters are set', () => {
    beforeEach(() => {
      db.searchAthletes.mockResolvedValue([]);
    });

    it('passes them to the db', async () => {
      await service.search(query({ division: 'RELAY_MEN', hasOpenAuctions: true }));

      expect(db.searchAthletes).toHaveBeenCalledWith(
        expect.objectContaining({ filters: expect.objectContaining({ division: 'RELAY_MEN', openOnly: true }) }),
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
      const cursor = encodeSearchCursor({ sort: 'sponsored', value: 5, id: athleteId('a1') });

      await expect(service.search(query({ cursor }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the cursor is malformed', () => {
    it('rejects with cursor_invalid', async () => {
      await expect(service.search(query({ cursor: 'garbage' }))).rejects.toThrow('cursor_invalid');
    });
  });

  describe('when the cursor is valid', () => {
    it('passes it to the db', async () => {
      const after = { sort: 'name' as const, value: 'Sam', id: athleteId('a1') };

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

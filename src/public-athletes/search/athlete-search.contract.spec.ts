import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { DomainErrorFilter } from '../../common/domain-error.filter';
import { athleteId } from '../../common/ids';
import { cents } from '../../common/money';
import type { TrustScore } from '../../common/trust-score';
import { createValidationPipe } from '../../common/validation-pipe';
import { TrustScoreService } from '../../trust/trust-score.service';
import { PublicAthletesController } from '../public-athletes.controller';
import { PublicAthletesService } from '../public-athletes.service';
import { AthleteSearchController } from './athlete-search.controller';
import { AthleteSearchDb } from './athlete-search.db';
import { AthleteSearchService } from './athlete-search.service';
import { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';

const forbiddenKey =
  /email|bib|photo|proof|password|stripe|strike|ban(?!d)|reason|isAdult|reviewed|payout|connect|document/i;

function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectKeys(item));
  }

  if (value instanceof Date || value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

describe('public athlete search contract', () => {
  describe('response shape', () => {
    let db: DeepMockProxy<AthleteSearchDb>;
    let trust: DeepMockProxy<TrustScoreService>;
    let controller: AthleteSearchController;

    beforeEach(() => {
      db = mockDeep<AthleteSearchDb>();
      trust = mockDeep<TrustScoreService>();
      controller = new AthleteSearchController(new AthleteSearchService(db, trust));
      db.searchAthletes.mockResolvedValue([
        {
          id: athleteId('a1'),
          name: 'Sam Kowalski',
          lifetimeSponsorshipCents: cents(1_250_000),
          upcomingRaceCount: 2,
          hasOpenAuctions: true,
          nextRaceDate: null,
        },
      ]);
      trust.getPublicForAthletes.mockResolvedValue(
        new Map([[athleteId('a1'), { score: 65 as TrustScore, band: 'good' }]]),
      );
    });

    it('exposes exactly the public keys at every level', async () => {
      const body = await controller.search(Object.assign(new AthleteSearchQueryDto(), { sort: 'name', limit: 20 }));

      expect(Object.keys(body).sort()).toEqual(['items', 'nextCursor']);
      expect(Object.keys(body.items[0]).sort()).toEqual([
        'displayName',
        'hasOpenAuctions',
        'id',
        'lifetimeSponsorshipCents',
        'trust',
        'upcomingRaceCount',
      ]);
      expect(Object.keys(body.items[0].trust).sort()).toEqual(['band', 'score']);
    });

    it('carries no forbidden key anywhere', async () => {
      const body = await controller.search(Object.assign(new AthleteSearchQueryDto(), { sort: 'name', limit: 20 }));

      expect(collectKeys(body).filter((key) => forbiddenKey.test(key))).toEqual([]);
    });

    it('never exposes the full surname', async () => {
      const body = await controller.search(Object.assign(new AthleteSearchQueryDto(), { sort: 'name', limit: 20 }));

      expect(body.items[0].displayName).toBe('Sam K.');
      expect(JSON.stringify(body)).not.toContain('Kowalski');
    });
  });

  describe('routing next to the profile route', () => {
    let app: NestExpressApplication;
    let baseUrl: string;
    const search = vi.fn();
    const profile = vi.fn();

    beforeEach(async () => {
      search.mockResolvedValue({ items: [], nextCursor: null });
      profile.mockResolvedValue({ displayName: 'Sam K.' });

      const moduleRef = await Test.createTestingModule({
        controllers: [PublicAthletesController, AthleteSearchController],
        providers: [
          { provide: AthleteSearchService, useValue: { search } },
          { provide: PublicAthletesService, useValue: { getProfile: profile } },
        ],
      }).compile();

      app = moduleRef.createNestApplication<NestExpressApplication>();
      app.useGlobalFilters(new DomainErrorFilter());
      app.useGlobalPipes(createValidationPipe());
      await app.listen(0);
      baseUrl = await app.getUrl();
    });

    afterEach(async () => {
      await app.close();
      vi.clearAllMocks();
    });

    describe('when requesting the collection root', () => {
      it('reaches the search handler with defaults', async () => {
        const response = await fetch(`${baseUrl}/public/athletes?q=sam`);

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('public, max-age=60');
        expect(search).toHaveBeenCalledWith(expect.objectContaining({ q: 'sam', sort: 'name', limit: 20 }));
        expect(profile).not.toHaveBeenCalled();
      });
    });

    describe('when requesting an athlete id', () => {
      it('still reaches the profile handler', async () => {
        const response = await fetch(`${baseUrl}/public/athletes/abc`);

        expect(response.status).toBe(200);
        expect(profile).toHaveBeenCalledWith('abc');
        expect(search).not.toHaveBeenCalled();
      });
    });

    describe('when the query is invalid', () => {
      it('responds 400', async () => {
        const response = await fetch(`${baseUrl}/public/athletes?limit=51`);

        expect(response.status).toBe(400);
        expect(search).not.toHaveBeenCalled();
      });
    });
  });
});

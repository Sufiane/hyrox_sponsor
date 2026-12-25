import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteSearchController } from './athlete-search.controller';
import { AthleteSearchService } from './athlete-search.service';
import { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';

describe('AthleteSearchController', () => {
  let service: DeepMockProxy<AthleteSearchService>;
  let controller: AthleteSearchController;

  beforeEach(() => {
    service = mockDeep<AthleteSearchService>();
    controller = new AthleteSearchController(service);
  });

  describe('route metadata', () => {
    it('is mounted at GET public/athletes', () => {
      expect(Reflect.getMetadata(PATH_METADATA, AthleteSearchController)).toBe('public/athletes');
      expect(Reflect.getMetadata(PATH_METADATA, AthleteSearchController.prototype.search)).toBe('/');
      expect(Reflect.getMetadata(METHOD_METADATA, AthleteSearchController.prototype.search)).toBe(0);
    });

    it('has no guards', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, AthleteSearchController)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, AthleteSearchController.prototype.search)).toBeUndefined();
    });

    it('sets a public Cache-Control header', () => {
      const headers = Reflect.getMetadata(HEADERS_METADATA, AthleteSearchController.prototype.search) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'public, max-age=60' });
    });

    it('throttles to 45 requests per 60 seconds', () => {
      const handler = AthleteSearchController.prototype.search;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(45);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });
  });

  describe('search', () => {
    it('passes the query to the service and returns its result', async () => {
      const query = new AthleteSearchQueryDto();
      const page = { items: [], nextCursor: null };

      service.search.mockResolvedValue(page);

      await expect(controller.search(query)).resolves.toEqual(page);
      expect(service.search).toHaveBeenCalledWith(query);
    });
  });
});

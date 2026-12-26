import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../../common/validation-pipe';
import { AthleteSearchQueryDto } from './athlete-search-query.dto';

const metadata: ArgumentMetadata = { type: 'query', metatype: AthleteSearchQueryDto };

function parse(query: Record<string, unknown>): Promise<AthleteSearchQueryDto> {
  return createValidationPipe().transform(query, metadata) as Promise<AthleteSearchQueryDto>;
}

describe('AthleteSearchQueryDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when no query is given', () => {
    it('applies the defaults', async () => {
      const result = await parse({});

      expect(result).toMatchObject({ sort: 'name', limit: 20 });
      expect(result.q).toBeUndefined();
      expect(result.hasOpenAuctions).toBeUndefined();
      expect(result.order).toBeUndefined();
    });
  });

  describe('when the query is valid', () => {
    it('converts types', async () => {
      const result = await parse({
        q: 'sam k',
        raceId: 'race-1',
        division: 'SINGLE_OPEN_MEN',
        hasOpenAuctions: 'true',
        sort: 'soonest',
        order: 'desc',
        gender: 'women',
        raceWithinDays: '30',
        limit: '50',
        cursor: 'abc',
      });

      expect(result).toMatchObject({
        q: 'sam k',
        raceId: 'race-1',
        division: 'SINGLE_OPEN_MEN',
        hasOpenAuctions: true,
        sort: 'soonest',
        order: 'desc',
        gender: 'women',
        raceWithinDays: 30,
        limit: 50,
        cursor: 'abc',
      });
    });
  });

  describe('when the query is invalid', () => {
    it.each([
      ['limit 0', { limit: '0' }],
      ['limit 51', { limit: '51' }],
      ['unknown division', { division: 'NOPE' }],
      ['hasOpenAuctions false', { hasOpenAuctions: 'false' }],
      ['unknown sort', { sort: 'trust' }],
      ['unknown order', { order: 'up' }],
      ['unknown gender', { gender: 'other' }],
      ['raceWithinDays 60', { raceWithinDays: '60' }],
      ['raceWithinDays text', { raceWithinDays: 'soon' }],
      ['cursor too long', { cursor: 'a'.repeat(201) }],
      ['q too long', { q: 'a'.repeat(51) }],
      ['unknown param', { country: 'fr' }],
    ])('rejects %s', async (_name, query) => {
      await expect(parse(query)).rejects.toThrow(BadRequestException);
    });
  });
});

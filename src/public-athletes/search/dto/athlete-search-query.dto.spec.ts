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

      expect(result).toMatchObject({ limit: 20 });
      expect(result.sort).toBeUndefined();
      expect(result.q).toBeUndefined();
      expect(result.hasOpenAuctions).toBeUndefined();
      expect(result.dir).toBeUndefined();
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
        dir: 'desc',
        gender: 'women',
        raceWithinDays: '30',
        country: 'es',
        limit: '50',
        cursor: 'abc',
      });

      expect(result).toMatchObject({
        q: 'sam k',
        raceId: 'race-1',
        division: 'SINGLE_OPEN_MEN',
        hasOpenAuctions: true,
        sort: 'soonest',
        dir: 'desc',
        gender: 'women',
        raceWithinDays: 30,
        country: 'es',
        limit: 50,
        cursor: 'abc',
      });
    });
  });

  describe('when sort or dir has an unknown value', () => {
    it('passes it through so the service can reject it with a specific code', async () => {
      await expect(parse({ sort: 'bogus', dir: 'up' })).resolves.toMatchObject({ sort: 'bogus', dir: 'up' });
    });
  });

  describe('when trustBand is any string', () => {
    it('passes it through so the service can reject it with a specific code', async () => {
      await expect(parse({ trustBand: 'elite' })).resolves.toMatchObject({ trustBand: 'elite' });
    });
  });

  describe('when the query is invalid', () => {
    it.each([
      ['limit 0', { limit: '0' }],
      ['limit 51', { limit: '51' }],
      ['unknown division', { division: 'NOPE' }],
      ['hasOpenAuctions false', { hasOpenAuctions: 'false' }],
      ['sort too long', { sort: 'a'.repeat(21) }],
      ['dir too long', { dir: 'a'.repeat(21) }],
      ['trustBand too long', { trustBand: 'a'.repeat(21) }],
      ['unknown gender', { gender: 'other' }],
      ['raceWithinDays 60', { raceWithinDays: '60' }],
      ['raceWithinDays text', { raceWithinDays: 'soon' }],
      ['cursor too long', { cursor: 'a'.repeat(201) }],
      ['q too long', { q: 'a'.repeat(51) }],
      ['country too long', { country: 'a'.repeat(9) }],
      ['unknown param', { region: 'fr' }],
    ])('rejects %s', async (_name, query) => {
      await expect(parse(query)).rejects.toThrow(BadRequestException);
    });
  });
});

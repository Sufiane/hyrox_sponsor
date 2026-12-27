import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { ListPublicAuctionsQueryDto } from './list-public-auctions-query.dto';

const metadata: ArgumentMetadata = { type: 'query', metatype: ListPublicAuctionsQueryDto };

function parse(query: Record<string, unknown>): Promise<ListPublicAuctionsQueryDto> {
  return createValidationPipe().transform(query, metadata) as Promise<ListPublicAuctionsQueryDto>;
}

describe('ListPublicAuctionsQueryDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when no query is given', () => {
    it('applies the default limit only', async () => {
      const result = await parse({});

      expect(result.limit).toBe(20);
      expect(result.status).toBeUndefined();
      expect(result.cursor).toBeUndefined();
    });
  });

  describe('when the query is valid', () => {
    it('converts types', async () => {
      const result = await parse({
        raceId: 'race-1',
        athleteId: 'athlete-1',
        zone: 'LEFT_PEC',
        status: 'closed',
        limit: '50',
        cursor: 'abc',
      });

      expect(result).toMatchObject({
        raceId: 'race-1',
        athleteId: 'athlete-1',
        zone: 'LEFT_PEC',
        status: 'closed',
        limit: 50,
        cursor: 'abc',
      });
    });
  });

  describe('when status has an unknown value', () => {
    it('passes it through so the service can reject it with a specific code', async () => {
      await expect(parse({ status: 'bogus' })).resolves.toMatchObject({ status: 'bogus' });
    });
  });

  describe('when the query is invalid', () => {
    it.each([
      ['limit 0', { limit: '0' }],
      ['limit 51', { limit: '51' }],
      ['limit text', { limit: 'many' }],
      ['unknown zone', { zone: 'HEAD' }],
      ['status too long', { status: 'a'.repeat(21) }],
      ['cursor too long', { cursor: 'a'.repeat(201) }],
      ['unknown param', { sort: 'price' }],
    ])('rejects %s', async (_name, query) => {
      await expect(parse(query)).rejects.toThrow(BadRequestException);
    });
  });
});

import { BadRequestException, Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { BanBidderBodyDto } from './ban-bidder-body.dto';

const metadata: ArgumentMetadata = { type: 'body', metatype: BanBidderBodyDto };

describe('BanBidderBodyDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the body is valid', () => {
    it.each([
      ['no fields', {}],
      ['the minimum duration', { durationDays: 1 }],
      ['the maximum duration', { durationDays: 365 }],
      ['a reason', { durationDays: 7, reason: 'chargeback abuse' }],
    ])('accepts %s', async (_name, body) => {
      await expect(createValidationPipe().transform(body, metadata)).resolves.toMatchObject(body);
    });
  });

  describe('when the body is invalid', () => {
    it.each([
      ['zero days', { durationDays: 0 }],
      ['more than 365 days', { durationDays: 366 }],
      ['fractional days', { durationDays: 1.5 }],
      ['a reason over 500 characters', { reason: 'x'.repeat(501) }],
    ])('rejects %s', async (_name, body) => {
      await expect(createValidationPipe().transform(body, metadata)).rejects.toThrow(BadRequestException);
    });
  });
});

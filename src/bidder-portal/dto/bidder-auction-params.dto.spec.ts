import { Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { createValidationPipe } from '../../common/validation-pipe';
import { BidderAuctionParamsDto } from './bidder-auction-params.dto';

const metadata: ArgumentMetadata = { type: 'param', metatype: BidderAuctionParamsDto };

describe('BidderAuctionParamsDto', () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the auction id is a normal string', () => {
    it('accepts and trims it', async () => {
      const result = (await createValidationPipe().transform(
        { auctionId: ' auction-1 ' },
        metadata,
      )) as BidderAuctionParamsDto;

      expect(result.auctionId).toBe('auction-1');
    });
  });

  describe('when the auction id is blank', () => {
    it('rejects it', async () => {
      await expect(createValidationPipe().transform({ auctionId: '   ' }, metadata)).rejects.toMatchObject({
        code: 'auction_id_invalid',
      });
    });
  });

  describe('when the auction id is longer than 64 characters', () => {
    it('rejects it', async () => {
      await expect(createValidationPipe().transform({ auctionId: 'a'.repeat(65) }, metadata)).rejects.toMatchObject({
        code: 'auction_id_invalid',
      });
    });
  });
});

import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError } from '../common/domain-error';
import { bidderId, bidderStrikeId, staffId } from '../common/ids';
import { BidderStrikeDb } from './bidder-strike.db';
import { BidderStrikeConfig } from './bidder-strike.config';
import { BidderStrikeService } from './bidder-strike.service';
import { ReverseBidderStrikeUsecase } from './usecases/reverse-bidder-strike/reverse-bidder-strike.usecase';

const id = bidderId('bidder-1');
const config = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };

describe('BidderStrikeService', () => {
  let db: DeepMockProxy<BidderStrikeDb>;
  let reverse: DeepMockProxy<ReverseBidderStrikeUsecase>;
  let service: BidderStrikeService;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<BidderStrikeDb>();
    reverse = mockDeep<ReverseBidderStrikeUsecase>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BidderStrikeService,
        { provide: BidderStrikeDb, useValue: db },
        { provide: BidderStrikeConfig, useValue: config },
        { provide: ReverseBidderStrikeUsecase, useValue: reverse },
      ],
    }).compile();
    service = moduleRef.get(BidderStrikeService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('listStrikes', () => {
    describe('when the bidder does not exist', () => {
      it('throws bidder_not_found', async () => {
        db.findSummary.mockResolvedValue(null);

        await expect(service.listStrikes(id)).rejects.toThrow(NotFoundError);
        await expect(service.listStrikes(id)).rejects.toThrow('bidder_not_found');
      });
    });

    describe('when the bidder exists', () => {
      const strikes = [
        {
          id: bidderStrikeId('strike-1'),
          reason: 'payment_failed',
          auctionId: null,
          createdAt: new Date('2026-12-01T00:00:00Z'),
          reversedAt: null,
        },
      ];

      beforeEach(() => {
        db.findByBidder.mockResolvedValue(strikes);
        db.countActive.mockResolvedValue(1);
      });

      it('returns strikes, active count and thresholds', async () => {
        db.findSummary.mockResolvedValue({ bannedAt: null, banExpiresAt: null, banReason: null });

        await expect(service.listStrikes(id)).resolves.toEqual({
          strikes,
          activeCount: 1,
          ban: { isBanned: false, bannedAt: null, banExpiresAt: null, banReason: null },
          thresholds: config,
        });
      });

      describe('when the ban is permanent', () => {
        it('reports banned', async () => {
          const bannedAt = new Date('2026-12-02T00:00:00Z');
          db.findSummary.mockResolvedValue({ bannedAt, banExpiresAt: null, banReason: 'manual' });

          const result = await service.listStrikes(id);

          expect(result.ban).toEqual({ isBanned: true, bannedAt, banExpiresAt: null, banReason: 'manual' });
        });
      });

      describe('when a temporary ban has expired', () => {
        it('reports not banned but keeps the columns', async () => {
          const bannedAt = new Date('2020-01-01T00:00:00Z');
          const banExpiresAt = new Date('2020-01-15T00:00:00Z');
          db.findSummary.mockResolvedValue({ bannedAt, banExpiresAt, banReason: 'strike_limit' });

          const result = await service.listStrikes(id);

          expect(result.ban).toEqual({ isBanned: false, bannedAt, banExpiresAt, banReason: 'strike_limit' });
        });
      });
    });
  });

  describe('reverseStrike', () => {
    it('delegates to the usecase', async () => {
      reverse.execute.mockResolvedValue(undefined);

      await expect(service.reverseStrike(bidderStrikeId('strike-1'), staffId('staff-1'))).resolves.toBeUndefined();
      expect(reverse.execute).toHaveBeenCalledWith({
        strikeId: bidderStrikeId('strike-1'),
        staffId: staffId('staff-1'),
      });
    });
  });
});

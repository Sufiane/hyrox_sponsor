import type { BidderAuctionDetailJson } from '@hyrox-sponsor/shared/bidder-portal';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { UnauthorizedError } from '../common/domain-error';
import { auctionId, bidderId } from '../common/ids';
import { BidderAuthenticator } from './bidder-authenticator';
import { BidderPortalDb } from './bidder-portal.db';
import { BidderPortalService } from './bidder-portal.service';
import { GetBidderAuctionUsecase } from './usecases/get-bidder-auction/get-bidder-auction.usecase';

const me = bidderId('bidder-1');

describe('BidderPortalService', () => {
  let db: DeepMockProxy<BidderPortalDb>;
  let authenticator: DeepMockProxy<BidderAuthenticator>;
  let usecase: DeepMockProxy<GetBidderAuctionUsecase>;
  let service: BidderPortalService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
    db = mockDeep<BidderPortalDb>();
    authenticator = mockDeep<BidderAuthenticator>();
    usecase = mockDeep<GetBidderAuctionUsecase>();
    service = new BidderPortalService(db, authenticator, usecase);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('listBids', () => {
    describe('when authentication fails', () => {
      beforeEach(() => {
        authenticator.authenticate.mockRejectedValue(new UnauthorizedError('bidder_token_required'));
      });

      it('rejects and never queries the db', async () => {
        await expect(service.listBids('bad')).rejects.toMatchObject({ code: 'bidder_token_required' });
        expect(db.listBidderAuctionRows).not.toHaveBeenCalled();
      });
    });

    describe('when authentication succeeds', () => {
      beforeEach(() => {
        authenticator.authenticate.mockResolvedValue(me);
        db.listBidderAuctionRows.mockResolvedValue([]);
      });

      it('queries one past the cap for the bidder', async () => {
        await service.listBids('token');

        expect(authenticator.authenticate).toHaveBeenCalledWith('token');
        expect(db.listBidderAuctionRows).toHaveBeenCalledWith(me, 101);
      });

      it('returns the mapped list stamped with the server time', async () => {
        await expect(service.listBids('token')).resolves.toEqual({
          items: [],
          truncated: false,
          serverNow: '2026-12-29T12:00:00.000Z',
        });
      });
    });
  });

  describe('getAuction', () => {
    it('delegates to the usecase and returns its result', async () => {
      const detail = { auctionId: 'auction-1' } as BidderAuctionDetailJson;

      usecase.execute.mockResolvedValue(detail);

      await expect(service.getAuction(auctionId('auction-1'), 'token')).resolves.toBe(detail);
      expect(usecase.execute).toHaveBeenCalledWith({ auctionId: 'auction-1', bidderToken: 'token' });
    });
  });
});

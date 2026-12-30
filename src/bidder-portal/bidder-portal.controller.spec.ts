import { HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { BidderAuctionDetailJson, BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
import { auctionId } from '../common/ids';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BidderPortalController } from './bidder-portal.controller';
import { BidderPortalService } from './bidder-portal.service';

describe('BidderPortalController', () => {
  let service: DeepMockProxy<BidderPortalService>;
  let controller: BidderPortalController;

  beforeEach(() => {
    service = mockDeep<BidderPortalService>();
    controller = new BidderPortalController(service);
  });

  describe('route metadata', () => {
    it('mounts GET bids under bidders/me', () => {
      expect(Reflect.getMetadata(PATH_METADATA, BidderPortalController)).toBe('bidders/me');
      expect(Reflect.getMetadata(PATH_METADATA, BidderPortalController.prototype.listBids)).toBe('bids');
      expect(Reflect.getMetadata(METHOD_METADATA, BidderPortalController.prototype.listBids)).toBe(0);
    });

    it('mounts GET auctions/:auctionId', () => {
      expect(Reflect.getMetadata(PATH_METADATA, BidderPortalController.prototype.getAuction)).toBe(
        'auctions/:auctionId',
      );
      expect(Reflect.getMetadata(METHOD_METADATA, BidderPortalController.prototype.getAuction)).toBe(0);
    });

    it('never caches either route', () => {
      for (const handler of [BidderPortalController.prototype.listBids, BidderPortalController.prototype.getAuction]) {
        const headers = Reflect.getMetadata(HEADERS_METADATA, handler) as { name: string; value: string }[];

        expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
      }
    });

    it('throttles the detail to 60 requests per 60 seconds', () => {
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', BidderPortalController.prototype.getAuction)).toBe(60);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', BidderPortalController.prototype.getAuction)).toBe(60_000);
    });

    it('throttles to 30 requests per 60 seconds', () => {
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', BidderPortalController.prototype.listBids)).toBe(30);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', BidderPortalController.prototype.listBids)).toBe(60_000);
    });
  });

  describe('listBids', () => {
    it('passes the token header to the service and returns its result', async () => {
      const list: BidderBidListJson = { items: [], truncated: false, serverNow: '2026-12-29T12:00:00.000Z' };

      service.listBids.mockResolvedValue(list);

      await expect(controller.listBids('token-1')).resolves.toBe(list);
      expect(service.listBids).toHaveBeenCalledWith('token-1');
    });

    it('passes an absent header through as undefined', async () => {
      await controller.listBids(undefined);

      expect(service.listBids).toHaveBeenCalledWith(undefined);
    });
  });

  describe('getAuction', () => {
    it('passes the path id and token header to the service and returns its result', async () => {
      const detail = { auctionId: 'auction-1' } as BidderAuctionDetailJson;

      service.getAuction.mockResolvedValue(detail);

      await expect(controller.getAuction({ auctionId: auctionId('auction-1') }, 'token-1')).resolves.toBe(detail);
      expect(service.getAuction).toHaveBeenCalledWith('auction-1', 'token-1');
    });
  });
});

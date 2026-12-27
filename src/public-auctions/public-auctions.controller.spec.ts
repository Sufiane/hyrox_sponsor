import { GUARDS_METADATA, HEADERS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId } from '../common/ids';
import { PublicAuctionsController } from './public-auctions.controller';
import { ListPublicAuctionsQueryDto } from './dto/list-public-auctions-query.dto';
import type { PublicAuctionDetail, PublicAuctionList } from './dto/public-auction-response';
import { PublicAuctionsService } from './public-auctions.service';

function headersOf(handler: unknown): { name: string; value: string }[] {
  return Reflect.getMetadata(HEADERS_METADATA, handler as object) as { name: string; value: string }[];
}

describe('PublicAuctionsController', () => {
  let service: DeepMockProxy<PublicAuctionsService>;
  let controller: PublicAuctionsController;

  beforeEach(() => {
    service = mockDeep<PublicAuctionsService>();
    controller = new PublicAuctionsController(service);
  });

  describe('route metadata', () => {
    it('mounts the list at public/auctions and the detail at :auctionId', () => {
      expect(Reflect.getMetadata(PATH_METADATA, PublicAuctionsController)).toBe('public/auctions');
      expect(Reflect.getMetadata(PATH_METADATA, PublicAuctionsController.prototype.list)).toBe('/');
      expect(Reflect.getMetadata(METHOD_METADATA, PublicAuctionsController.prototype.list)).toBe(0);
      expect(Reflect.getMetadata(PATH_METADATA, PublicAuctionsController.prototype.get)).toBe(':auctionId');
      expect(Reflect.getMetadata(METHOD_METADATA, PublicAuctionsController.prototype.get)).toBe(0);
    });

    it('has no guards', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAuctionsController)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAuctionsController.prototype.list)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, PublicAuctionsController.prototype.get)).toBeUndefined();
    });

    it('caches the list for 10 seconds and never the detail', () => {
      expect(headersOf(PublicAuctionsController.prototype.list)).toContainEqual({
        name: 'Cache-Control',
        value: 'public, max-age=10',
      });
      expect(headersOf(PublicAuctionsController.prototype.get)).toContainEqual({
        name: 'Cache-Control',
        value: 'no-store',
      });
    });

    it('throttles the list to 45 and the detail to 60 requests per 60 seconds', () => {
      const { list, get } = PublicAuctionsController.prototype;

      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', list)).toBe(45);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', list)).toBe(60_000);
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', get)).toBe(60);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', get)).toBe(60_000);
    });
  });

  describe('get', () => {
    it('passes the path auction id to the service and returns its result', async () => {
      const detail = { id: auctionId('auction-1') } as PublicAuctionDetail;

      service.getDetail.mockResolvedValue(detail);

      await expect(controller.get({ auctionId: auctionId('auction-1') })).resolves.toBe(detail);
      expect(service.getDetail).toHaveBeenCalledWith('auction-1');
    });
  });

  describe('list', () => {
    it('passes the query to the service and returns its result', async () => {
      const list: PublicAuctionList = { items: [], nextCursor: null, serverNow: new Date() };
      const query = new ListPublicAuctionsQueryDto();

      service.list.mockResolvedValue(list);

      await expect(controller.list(query)).resolves.toBe(list);
      expect(service.list).toHaveBeenCalledWith(query);
    });
  });
});

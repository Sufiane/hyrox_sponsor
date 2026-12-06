import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { AuctionId, DisputeId } from '../common/ids';
import type { AuctionDisputeParamsDto } from './dto/auction-dispute-params.dto';
import type { RaiseDisputeDto } from './dto/raise-dispute.dto';
import { DisputeService } from './dispute.service';
import { BidderDisputeController } from './bidder-dispute.controller';

describe('BidderDisputeController', () => {
  const auctionId = 'auction-1' as AuctionId;
  const disputeId = 'dispute-1' as DisputeId;
  const params = { auctionId } as AuctionDisputeParamsDto;
  const body = { reason: 'no sponsorship' } as RaiseDisputeDto;
  let service: DeepMockProxy<DisputeService>;
  let controller: BidderDisputeController;

  beforeEach(() => {
    service = mockDeep<DisputeService>();
    controller = new BidderDisputeController(service);
  });

  describe('class metadata', () => {
    it('serves the auction dispute route', () => {
      const path = Reflect.getMetadata('path', BidderDisputeController) as string;

      expect(path).toContain('auctions/:auctionId/disputes');
    });

    it('applies a throttle to the raise route', () => {
      const limit = Reflect.getMetadata('THROTTLER:LIMITdefault', BidderDisputeController.prototype.raise) as number;
      const ttl = Reflect.getMetadata('THROTTLER:TTLdefault', BidderDisputeController.prototype.raise) as number;

      expect(limit).toBe(10);
      expect(ttl).toBe(60_000);
    });
  });

  describe('raise', () => {
    describe('when the bidder token is present', () => {
      it('delegates with the token and returns the result', async () => {
        const result = { disputeId, auctionId, status: 'OPEN' as const };
        service.raise.mockResolvedValue(result);

        await expect(controller.raise(params, body, 'token-1')).resolves.toBe(result);
        expect(service.raise).toHaveBeenCalledWith({ auctionId, bidderToken: 'token-1', reason: 'no sponsorship' });
      });
    });

    describe('when the bidder token is missing', () => {
      it('passes undefined through to the service', async () => {
        service.raise.mockResolvedValue({ disputeId, auctionId, status: 'OPEN' as const });

        await controller.raise(params, body, undefined);

        expect(service.raise).toHaveBeenCalledWith({ auctionId, bidderToken: undefined, reason: 'no sponsorship' });
      });
    });

    describe('when the service rejects', () => {
      it('propagates the error', async () => {
        service.raise.mockRejectedValue(new ConflictError('dispute_not_eligible'));

        await expect(controller.raise(params, body, 'token-1')).rejects.toThrow('dispute_not_eligible');
      });

      it('propagates a missing auction', async () => {
        service.raise.mockRejectedValue(new NotFoundError('auction_not_found'));

        await expect(controller.raise(params, body, 'token-1')).rejects.toThrow('auction_not_found');
      });
    });
  });
});

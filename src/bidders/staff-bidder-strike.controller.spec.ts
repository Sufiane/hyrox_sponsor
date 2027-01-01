import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { BidderId, BidderStrikeId, StaffId } from '../common/ids';
import { STAFF_AUDITED_KEY } from '../staff-audit/staff-audited.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { BidderStrikeService, type BidderStrikeList } from './bidder-strike.service';
import type { BanBidderBodyDto } from './dto/ban-bidder-body.dto';
import type { BidderIdParamsDto } from './dto/bidder-id-params.dto';
import type { BidderStrikeIdParamsDto } from './dto/bidder-strike-id-params.dto';
import { StaffBidderStrikeController } from './staff-bidder-strike.controller';

describe('StaffBidderStrikeController', () => {
  const bidderId = 'bidder-1' as BidderId;
  const strikeId = 'strike-1' as BidderStrikeId;
  const staffId = 'staff-1' as StaffId;
  let service: DeepMockProxy<BidderStrikeService>;
  let controller: StaffBidderStrikeController;

  beforeEach(() => {
    service = mockDeep<BidderStrikeService>();
    controller = new StaffBidderStrikeController(service);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      const guards = Reflect.getMetadata('__guards__', StaffBidderStrikeController) as unknown[];

      expect(guards).toContain(StaffGuard);
    });

    it('responds 204 for reverse', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffBidderStrikeController.prototype.reverse) as number;

      expect(status).toBe(204);
    });

    it('audits reverse', () => {
      const options = Reflect.getMetadata(STAFF_AUDITED_KEY, StaffBidderStrikeController.prototype.reverse) as unknown;

      expect(options).toEqual({
        action: 'bidder_strike.reverse',
        targetType: 'bidder_strike',
        targetParam: 'strikeId',
      });
    });

    it.each(['ban', 'unban'] as const)('responds 204 for %s', (method) => {
      const status = Reflect.getMetadata('__httpCode__', StaffBidderStrikeController.prototype[method]) as number;

      expect(status).toBe(204);
    });

    it('audits ban with the body fields', () => {
      const options = Reflect.getMetadata(STAFF_AUDITED_KEY, StaffBidderStrikeController.prototype.ban) as unknown;

      expect(options).toEqual({
        action: 'bidder.ban',
        targetType: 'bidder',
        targetParam: 'bidderId',
        bodyFields: ['durationDays', 'reason'],
      });
    });

    it('audits unban', () => {
      const options = Reflect.getMetadata(STAFF_AUDITED_KEY, StaffBidderStrikeController.prototype.unban) as unknown;

      expect(options).toEqual({ action: 'bidder.unban', targetType: 'bidder', targetParam: 'bidderId' });
    });

    it('sets Cache-Control no-store on the list route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffBidderStrikeController.prototype.list) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });
  });

  describe('list', () => {
    describe('when the bidder exists', () => {
      it('returns the service result', async () => {
        const result = { strikes: [], activeCount: 0 } as unknown as BidderStrikeList;
        service.listStrikes.mockResolvedValue(result);

        await expect(controller.list({ bidderId } as BidderIdParamsDto)).resolves.toBe(result);
        expect(service.listStrikes).toHaveBeenCalledWith(bidderId);
      });
    });

    describe('when the bidder is missing', () => {
      it('propagates the error', async () => {
        service.listStrikes.mockRejectedValue(new NotFoundError('bidder_not_found'));

        await expect(controller.list({ bidderId } as BidderIdParamsDto)).rejects.toThrow('bidder_not_found');
      });
    });
  });

  describe('reverse', () => {
    describe('when the strike is reversible', () => {
      it('delegates with the staff id and resolves undefined', async () => {
        service.reverseStrike.mockResolvedValue(undefined);

        await expect(controller.reverse(staffId, { strikeId } as BidderStrikeIdParamsDto)).resolves.toBeUndefined();
        expect(service.reverseStrike).toHaveBeenCalledWith(strikeId, staffId);
      });
    });

    describe('when the strike is already reversed', () => {
      it('propagates the conflict', async () => {
        service.reverseStrike.mockRejectedValue(new ConflictError('bidder_strike_already_reversed'));

        await expect(controller.reverse(staffId, { strikeId } as BidderStrikeIdParamsDto)).rejects.toThrow(
          'bidder_strike_already_reversed',
        );
      });
    });
  });

  describe('ban', () => {
    describe('when the bidder exists', () => {
      it('delegates with the staff id and duration', async () => {
        service.ban.mockResolvedValue(undefined);

        await expect(
          controller.ban(
            staffId,
            { bidderId } as BidderIdParamsDto,
            { durationDays: 7, reason: 'abuse' } as BanBidderBodyDto,
          ),
        ).resolves.toBeUndefined();
        expect(service.ban).toHaveBeenCalledWith(bidderId, staffId, { durationDays: 7 });
      });
    });

    describe('when the bidder is missing', () => {
      it('propagates the error', async () => {
        service.ban.mockRejectedValue(new NotFoundError('bidder_not_found'));

        await expect(
          controller.ban(staffId, { bidderId } as BidderIdParamsDto, {} as BanBidderBodyDto),
        ).rejects.toThrow('bidder_not_found');
      });
    });
  });

  describe('unban', () => {
    describe('when the bidder is banned', () => {
      it('delegates with the staff id', async () => {
        service.unban.mockResolvedValue(undefined);

        await expect(controller.unban(staffId, { bidderId } as BidderIdParamsDto)).resolves.toBeUndefined();
        expect(service.unban).toHaveBeenCalledWith(bidderId, staffId);
      });
    });

    describe('when the bidder is not banned', () => {
      it('propagates the conflict', async () => {
        service.unban.mockRejectedValue(new ConflictError('bidder_not_banned'));

        await expect(controller.unban(staffId, { bidderId } as BidderIdParamsDto)).rejects.toThrow('bidder_not_banned');
      });
    });
  });
});

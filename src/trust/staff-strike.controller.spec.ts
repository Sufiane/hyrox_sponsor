import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../common/domain-error';
import type { AthleteId, StaffId, StrikeId } from '../common/ids';
import { StaffGuard } from '../staff-auth/staff.guard';
import type { AthleteIdParamsDto } from './dto/athlete-id-params.dto';
import type { StrikeIdParamsDto } from './dto/strike-id-params.dto';
import { StaffStrikeController } from './staff-strike.controller';
import { TrustService, type AthleteStrikeList } from './trust.service';

describe('StaffStrikeController', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const strikeId = 'strike-1' as StrikeId;
  const staffId = 'staff-1' as StaffId;
  let service: DeepMockProxy<TrustService>;
  let controller: StaffStrikeController;

  beforeEach(() => {
    service = mockDeep<TrustService>();
    controller = new StaffStrikeController(service);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      const guards = Reflect.getMetadata('__guards__', StaffStrikeController) as unknown[];

      expect(guards).toContain(StaffGuard);
    });

    it('responds 204 for reverse', () => {
      const status = Reflect.getMetadata('__httpCode__', StaffStrikeController.prototype.reverse) as number;

      expect(status).toBe(204);
    });

    it('sets Cache-Control no-store on the list route', () => {
      const headers = Reflect.getMetadata('__headers__', StaffStrikeController.prototype.list) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });
  });

  describe('list', () => {
    describe('when the athlete exists', () => {
      it('returns the service result', async () => {
        const result = { strikes: [], activeCount: 0, isBanned: false, bannedAt: null, banReason: null };
        service.listStrikes.mockResolvedValue(result as AthleteStrikeList);

        await expect(controller.list({ athleteId } as AthleteIdParamsDto)).resolves.toBe(result);
        expect(service.listStrikes).toHaveBeenCalledWith(athleteId);
      });
    });

    describe('when the athlete is missing', () => {
      it('propagates the error', async () => {
        service.listStrikes.mockRejectedValue(new NotFoundError('athlete_not_found'));

        await expect(controller.list({ athleteId } as AthleteIdParamsDto)).rejects.toThrow('athlete_not_found');
      });
    });
  });

  describe('reverse', () => {
    describe('when the strike is reversible', () => {
      it('delegates with the staff id and resolves undefined', async () => {
        service.reverseStrike.mockResolvedValue(undefined);

        await expect(controller.reverse(staffId, { strikeId } as StrikeIdParamsDto)).resolves.toBeUndefined();
        expect(service.reverseStrike).toHaveBeenCalledWith(strikeId, staffId);
      });
    });

    describe('when the strike is missing', () => {
      it('propagates the not found error', async () => {
        service.reverseStrike.mockRejectedValue(new NotFoundError('strike_not_found'));

        await expect(controller.reverse(staffId, { strikeId } as StrikeIdParamsDto)).rejects.toThrow(
          'strike_not_found',
        );
      });
    });

    describe('when the strike is already reversed', () => {
      it('propagates the conflict', async () => {
        service.reverseStrike.mockRejectedValue(new ConflictError('strike_already_reversed'));

        await expect(controller.reverse(staffId, { strikeId } as StrikeIdParamsDto)).rejects.toThrow(
          'strike_already_reversed',
        );
      });
    });
  });
});

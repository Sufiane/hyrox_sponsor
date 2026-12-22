import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { raceEntryId, staffId } from '../../../common/ids';
import type { RaceEntryParamsDto } from '../../../races/dto/race-entry-params.dto';
import { StaffGuard } from '../../../staff-auth/staff.guard';
import { StaffBlockedPayoutsController } from './staff-blocked-payouts.controller';
import type { StaffBlockedPayoutsUsecase } from './staff-blocked-payouts.usecase';

describe('StaffBlockedPayoutsController', () => {
  let usecase: DeepMockProxy<StaffBlockedPayoutsUsecase>;
  let controller: StaffBlockedPayoutsController;

  beforeEach(() => {
    usecase = mockDeep<StaffBlockedPayoutsUsecase>();
    controller = new StaffBlockedPayoutsController(usecase);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level under staff/blocked-payouts', () => {
      const guards = Reflect.getMetadata('__guards__', StaffBlockedPayoutsController) as unknown[];
      const prefix = Reflect.getMetadata('path', StaffBlockedPayoutsController) as string;

      expect(guards).toContain(StaffGuard);
      expect(prefix).toBe('staff/blocked-payouts');
    });

    it('marks the list as no-store', () => {
      const headers = Reflect.getMetadata('__headers__', StaffBlockedPayoutsController.prototype.list) as {
        name: string;
        value: string;
      }[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    it('routes nudge to POST :raceEntryId/nudge with 204', () => {
      const path = Reflect.getMetadata('path', StaffBlockedPayoutsController.prototype.nudge) as string;
      const status = Reflect.getMetadata('__httpCode__', StaffBlockedPayoutsController.prototype.nudge) as number;

      expect(path).toBe(':raceEntryId/nudge');
      expect(status).toBe(204);
    });
  });

  describe('list', () => {
    it('delegates to the usecase', async () => {
      usecase.list.mockResolvedValue({ items: [], total: 0 });

      await expect(controller.list()).resolves.toEqual({ items: [], total: 0 });
      expect(usecase.list).toHaveBeenCalledWith(expect.any(Date));
    });
  });

  describe('nudge', () => {
    it('delegates with the branded entry id and staff id', async () => {
      usecase.nudge.mockResolvedValue(undefined);

      await controller.nudge(staffId('staff-1'), { raceEntryId: raceEntryId('entry-1') } as RaceEntryParamsDto);

      expect(usecase.nudge).toHaveBeenCalledWith('entry-1', 'staff-1', expect.any(Date));
    });
  });
});

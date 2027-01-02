import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { RaceId } from '../common/ids';
import { STAFF_AUDITED_KEY, type StaffAuditedOptions } from '../staff-audit/staff-audited.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import type { CreateRaceDto } from './dto/create-race.dto';
import type { RaceIdParamsDto } from './dto/race-id-params.dto';
import type { UpdateRaceDto } from './dto/update-race.dto';
import { StaffRaceController } from './staff-race.controller';
import { StaffRaceService } from './staff-race.service';

describe('StaffRaceController', () => {
  const params = { raceId: 'race-1' as RaceId } as RaceIdParamsDto;
  const race = { id: 'race-1' };
  let service: DeepMockProxy<StaffRaceService>;
  let controller: StaffRaceController;

  function auditOf(method: keyof StaffRaceController): StaffAuditedOptions | undefined {
    return Reflect.getMetadata(STAFF_AUDITED_KEY, StaffRaceController.prototype[method]) as
      StaffAuditedOptions | undefined;
  }

  beforeEach(() => {
    service = mockDeep<StaffRaceService>();
    controller = new StaffRaceController(service);
  });

  describe('class metadata', () => {
    it('applies StaffGuard at class level', () => {
      expect(Reflect.getMetadata('__guards__', StaffRaceController) as unknown[]).toContain(StaffGuard);
    });

    it.each(['list', 'getById'] as const)('sets Cache-Control no-store on %s', (method) => {
      const headers = Reflect.getMetadata('__headers__', StaffRaceController.prototype[method]) as unknown[];

      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
    });

    it.each(['archive', 'unarchive'] as const)('responds 204 for %s', (method) => {
      expect(Reflect.getMetadata('__httpCode__', StaffRaceController.prototype[method])).toBe(204);
    });

    it.each([
      ['create', 'race.create'],
      ['update', 'race.update'],
      ['archive', 'race.archive'],
      ['unarchive', 'race.unarchive'],
    ] as const)('audits %s as %s on a race target', (method, action) => {
      expect(auditOf(method)).toMatchObject({ action, targetType: 'race' });
    });

    it('takes the create audit target from the response id', () => {
      expect(auditOf('create')?.targetResponseField).toBe('id');
    });
  });

  describe('list', () => {
    describe('when includeArchived is omitted', () => {
      it('lists active races only', async () => {
        service.list.mockResolvedValue([race] as never);

        await expect(controller.list({})).resolves.toEqual([race]);
        expect(service.list).toHaveBeenCalledWith(false);
      });
    });

    describe('when includeArchived is true', () => {
      it('includes archived races', async () => {
        await controller.list({ includeArchived: true });

        expect(service.list).toHaveBeenCalledWith(true);
      });
    });
  });

  describe('getById', () => {
    it('returns the service result', async () => {
      service.getById.mockResolvedValue(race as never);

      await expect(controller.getById(params)).resolves.toBe(race);
    });
  });

  describe('create', () => {
    it('delegates the body and returns the race', async () => {
      const body = { name: 'Hyrox' } as CreateRaceDto;
      service.create.mockResolvedValue(race as never);

      await expect(controller.create(body)).resolves.toBe(race);
      expect(service.create).toHaveBeenCalledWith(body);
    });
  });

  describe('update', () => {
    it('delegates the id and body', async () => {
      const body = { venue: 'Hall' } as UpdateRaceDto;
      service.update.mockResolvedValue(race as never);

      await expect(controller.update(params, body)).resolves.toBe(race);
      expect(service.update).toHaveBeenCalledWith(params.raceId, body);
    });
  });

  describe.each(['archive', 'unarchive'] as const)('%s', (method) => {
    it('delegates the id', async () => {
      await controller[method](params);

      expect(service[method]).toHaveBeenCalledWith(params.raceId);
    });
  });
});

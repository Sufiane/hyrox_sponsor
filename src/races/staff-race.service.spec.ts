import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../common/country-code';
import type { IanaTimezone } from '../common/iana-timezone';
import type { RaceId } from '../common/ids';
import { StaffRaceDb } from './staff-race.db';
import { StaffRaceService, type CreateRaceInput } from './staff-race.service';

describe('StaffRaceService', () => {
  const id = 'race-1' as RaceId;
  const date = new Date('2027-03-06T08:00:00Z');
  const input: CreateRaceInput = {
    name: 'Hyrox  Paris',
    date,
    timezone: 'Europe/Paris' as IanaTimezone,
    location: 'Paris',
    venue: 'Paris Expo',
    country: 'FR' as CountryCode,
    divisions: ['SINGLE_OPEN_MEN'],
  };
  const race = { id, name: 'Hyrox Paris', date, timezone: 'Europe/Paris', archivedAt: null };
  let db: DeepMockProxy<StaffRaceDb>;
  let service: StaffRaceService;
  let warn: MockInstance;

  beforeEach(() => {
    db = mockDeep<StaffRaceDb>();
    service = new StaffRaceService(db);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('list', () => {
    it('passes the archived flag to the db', async () => {
      db.list.mockResolvedValue([race] as never);

      await expect(service.list(true)).resolves.toEqual([race]);
      expect(db.list).toHaveBeenCalledWith(true);
    });
  });

  describe('getById', () => {
    describe('when the race is missing', () => {
      it('throws race_not_found and logs', async () => {
        db.findById.mockResolvedValue(null);

        await expect(service.getById(id)).rejects.toThrow(new NotFoundException('race_not_found'));
        expect(warn).toHaveBeenCalledWith(`Race ${id} not found`);
      });
    });

    describe('when the race exists', () => {
      it('returns it', async () => {
        db.findById.mockResolvedValue(race as never);

        await expect(service.getById(id)).resolves.toEqual(race);
      });
    });
  });

  describe('create', () => {
    describe('when the race is new', () => {
      it('stores it with the derived name key', async () => {
        db.create.mockResolvedValue(race as never);

        await expect(service.create(input)).resolves.toEqual(race);
        expect(db.create).toHaveBeenCalledWith({ ...input, nameKey: 'hyrox_paris' });
      });
    });

    describe('when name, date and timezone already exist', () => {
      it('throws race_duplicate', async () => {
        db.create.mockResolvedValue(null);

        await expect(service.create(input)).rejects.toThrow(new ConflictException('race_duplicate'));
      });
    });
  });

  describe('update', () => {
    describe('when the race is missing', () => {
      it('throws race_not_found', async () => {
        db.findById.mockResolvedValue(null);

        await expect(service.update(id, { venue: 'Hall' })).rejects.toThrow('race_not_found');
      });
    });

    describe('when the race is archived', () => {
      it('throws race_archived', async () => {
        db.findById.mockResolvedValue({ ...race, archivedAt: new Date() } as never);

        await expect(service.update(id, { venue: 'Hall' })).rejects.toThrow(new ConflictException('race_archived'));
      });
    });

    describe('when the race is active', () => {
      beforeEach(() => {
        db.findById.mockResolvedValue(race as never);
        db.update.mockResolvedValue(race as never);
      });

      describe('when only non-identity fields change', () => {
        it('updates without counting entries', async () => {
          await service.update(id, { venue: 'Hall', divisions: ['RELAY_MIXED'] });

          expect(db.countEntries).not.toHaveBeenCalled();
          expect(db.update).toHaveBeenCalledWith(id, { venue: 'Hall', divisions: ['RELAY_MIXED'] });
        });
      });

      describe('when identity fields are sent unchanged', () => {
        it('updates without counting entries', async () => {
          await service.update(id, {
            name: 'Hyrox Paris',
            date: new Date(date),
            timezone: 'Europe/Paris' as IanaTimezone,
          });

          expect(db.countEntries).not.toHaveBeenCalled();
        });
      });

      describe('when divisions are sent and no entry uses a removed one', () => {
        it('updates', async () => {
          db.countEntriesOutsideDivisions.mockResolvedValue(0);

          await service.update(id, { divisions: ['RELAY_MIXED'] });

          expect(db.countEntriesOutsideDivisions).toHaveBeenCalledWith(id, ['RELAY_MIXED']);
          expect(db.update).toHaveBeenCalled();
        });
      });

      describe('when an entry uses a removed division', () => {
        it('throws race_division_in_use', async () => {
          db.countEntriesOutsideDivisions.mockResolvedValue(1);

          await expect(service.update(id, { divisions: ['RELAY_MIXED'] })).rejects.toThrow(
            new ConflictException('race_division_in_use'),
          );
          expect(db.update).not.toHaveBeenCalled();
        });
      });

      describe('when the name changes and there are no entries', () => {
        it('updates name and name key', async () => {
          db.countEntries.mockResolvedValue(0);

          await service.update(id, { name: 'Hyrox Lyon' });

          expect(db.update).toHaveBeenCalledWith(id, { name: 'Hyrox Lyon', nameKey: 'hyrox_lyon' });
        });
      });

      describe.each([
        ['name', { name: 'Hyrox Lyon' }],
        ['date', { date: new Date('2027-04-01T08:00:00Z') }],
        ['timezone', { timezone: 'Europe/London' as IanaTimezone }],
      ])('when the %s changes and entries exist', (_field, change) => {
        it('throws race_has_entries', async () => {
          db.countEntries.mockResolvedValue(2);

          await expect(service.update(id, change)).rejects.toThrow(new ConflictException('race_has_entries'));
          expect(db.update).not.toHaveBeenCalled();
        });
      });

      describe('when the new identity collides with another race', () => {
        it('throws race_duplicate', async () => {
          db.countEntries.mockResolvedValue(0);
          db.update.mockResolvedValue(null);

          await expect(service.update(id, { name: 'Hyrox Lyon' })).rejects.toThrow(
            new ConflictException('race_duplicate'),
          );
        });
      });
    });
  });

  describe('archive', () => {
    describe('when the race is active', () => {
      it('sets archivedAt', async () => {
        db.findById.mockResolvedValue(race as never);

        await service.archive(id);

        expect(db.setArchivedAt).toHaveBeenCalledWith(id, expect.any(Date));
      });
    });

    describe('when the race is already archived', () => {
      it('throws race_already_archived', async () => {
        db.findById.mockResolvedValue({ ...race, archivedAt: new Date() } as never);

        await expect(service.archive(id)).rejects.toThrow(new ConflictException('race_already_archived'));
      });
    });

    describe('when the race is missing', () => {
      it('throws race_not_found', async () => {
        db.findById.mockResolvedValue(null);

        await expect(service.archive(id)).rejects.toThrow('race_not_found');
      });
    });
  });

  describe('unarchive', () => {
    describe('when the race is archived', () => {
      it('clears archivedAt', async () => {
        db.findById.mockResolvedValue({ ...race, archivedAt: new Date() } as never);

        await service.unarchive(id);

        expect(db.setArchivedAt).toHaveBeenCalledWith(id, null);
      });
    });

    describe('when the race is not archived', () => {
      it('throws race_not_archived', async () => {
        db.findById.mockResolvedValue(race as never);

        await expect(service.unarchive(id)).rejects.toThrow(new ConflictException('race_not_archived'));
      });
    });
  });
});

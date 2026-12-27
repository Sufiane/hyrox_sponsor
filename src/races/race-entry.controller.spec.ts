import { UnauthorizedException } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { RaceEntryController } from './race-entry.controller';
import { RaceEntryService } from './race-entry.service';
import type { IanaTimezone } from '../common/iana-timezone';
import type { AthleteId } from '../common/ids';
import type { AthleteParamsDto } from '../athletes/dto/athlete-params.dto';
import type { LogRaceDto } from './dto/log-race.dto';

describe('RaceEntryController', () => {
  let service: DeepMockProxy<RaceEntryService>;
  let controller: RaceEntryController;

  beforeEach(() => {
    service = mockDeep<RaceEntryService>();
    controller = new RaceEntryController(service);
  });

  describe('logRace', () => {
    const entry = { id: 'entry-1' };
    const currentAthleteId = 'athlete-1' as AthleteId;
    const params = { athleteId: 'athlete-2' as AthleteId } as AthleteParamsDto;
    const body: LogRaceDto = {
      name: 'Hyrox Chicago',
      date: new Date('2026-11-14T15:00:00Z'),
      timezone: 'America/Chicago' as IanaTimezone,
      location: 'Chicago, IL',
      division: 'SINGLE_OPEN_MEN',
    };

    describe('when the token carries no athlete id', () => {
      it('throws invalid_token', async () => {
        expect(() => controller.logRace(undefined, params, body)).toThrow(UnauthorizedException);
        expect(() => controller.logRace(undefined, params, body)).toThrow('invalid_token');
        expect(service.logRace).not.toHaveBeenCalled();
      });
    });

    describe('when authenticated', () => {
      beforeEach(() => {
        service.logRace.mockResolvedValue(entry as never);
      });

      it('passes both ids and the mapped body to the service', async () => {
        await controller.logRace(currentAthleteId, params, body);

        expect(service.logRace).toHaveBeenCalledWith({
          currentAthleteId: 'athlete-1',
          targetAthleteId: 'athlete-2',
          input: {
            name: 'Hyrox Chicago',
            date: new Date('2026-11-14T15:00:00Z'),
            timezone: 'America/Chicago',
            location: 'Chicago, IL',
            division: 'SINGLE_OPEN_MEN',
          },
        });
      });

      it('does not pass the DTO instance through', async () => {
        await controller.logRace(currentAthleteId, params, body);

        expect(service.logRace.mock.calls[0][0].input).not.toBe(body);
      });

      it('returns the service result', async () => {
        const result = await controller.logRace(currentAthleteId, params, body);

        expect(result).toBe(entry);
      });
    });
  });
});

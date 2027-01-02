import { Logger, type ArgumentMetadata } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { InvalidValueError } from '../../common/domain-error';
import { createValidationPipe } from '../../common/validation-pipe';
import { CreateRaceDto } from './create-race.dto';
import { ListStaffRacesQueryDto } from './list-staff-races-query.dto';
import { UpdateRaceDto } from './update-race.dto';

const valid = {
  name: 'Hyrox Paris',
  date: '2027-03-06T09:00:00+01:00',
  timezone: 'Europe/Paris',
  location: 'Paris',
  venue: 'Paris Expo',
  country: 'fr',
  divisions: ['SINGLE_OPEN_MEN', 'RELAY_MIXED'],
};

describe('staff race dtos', () => {
  let warn: MockInstance;

  async function parse<T>(metatype: new () => T, body: unknown, type: 'body' | 'query' = 'body'): Promise<T> {
    const metadata: ArgumentMetadata = { type, metatype };

    return (await createValidationPipe().transform(body, metadata)) as T;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  describe('CreateRaceDto', () => {
    describe('when the body is valid', () => {
      it('normalises the values', async () => {
        const result = await parse(CreateRaceDto, { ...valid, name: '  Hyrox   Paris ' });

        expect({ ...result }).toEqual({
          ...valid,
          name: 'Hyrox Paris',
          date: new Date('2027-03-06T08:00:00Z'),
          country: 'FR',
        });
      });
    });

    describe('when a required field is missing', () => {
      it.each(['name', 'date', 'timezone', 'location', 'venue', 'country', 'divisions'])('rejects %s', async (key) => {
        await expect(parse(CreateRaceDto, { ...valid, [key]: undefined })).rejects.toThrow('validation_failed');
      });
    });

    describe('when the name or venue is over 120 characters', () => {
      it.each(['name', 'venue'])('rejects %s', async (key) => {
        await expect(parse(CreateRaceDto, { ...valid, [key]: 'a'.repeat(121) })).rejects.toThrow('validation_failed');
      });
    });

    describe('when the country is not a known code', () => {
      it('rejects with country_invalid', async () => {
        await expect(parse(CreateRaceDto, { ...valid, country: 'ZZ' })).rejects.toThrow(InvalidValueError);
      });
    });

    describe('when the timezone is not an IANA id', () => {
      it('rejects with iana_timezone_invalid', async () => {
        await expect(parse(CreateRaceDto, { ...valid, timezone: 'Mars/Base' })).rejects.toThrow(InvalidValueError);
      });
    });

    describe('when the date is outside the allowed range', () => {
      it.each(['2016-12-31T09:00:00Z', '2029-01-01T09:00:00Z', '2027-03-06'])('rejects %s', async (date) => {
        await expect(parse(CreateRaceDto, { ...valid, date })).rejects.toThrow('validation_failed');
      });
    });

    describe('when the divisions are empty, duplicated or unknown', () => {
      it.each([[[]], [['RELAY_MIXED', 'RELAY_MIXED']], [['OPEN']], ['RELAY_MIXED']])(
        'rejects %j',
        async (divisions) => {
          await expect(parse(CreateRaceDto, { ...valid, divisions })).rejects.toThrow('validation_failed');
        },
      );
    });

    describe('when the result source is set', () => {
      it('accepts a known value', async () => {
        const result = await parse(CreateRaceDto, { ...valid, resultSource: 'OFFICIAL_IMPORT' });

        expect(result.resultSource).toBe('OFFICIAL_IMPORT');
      });

      it.each(['OTHER', null])('rejects %s', async (resultSource) => {
        await expect(parse(CreateRaceDto, { ...valid, resultSource })).rejects.toThrow('validation_failed');
      });
    });

    describe('when the body has an unknown field', () => {
      it('rejects it', async () => {
        await expect(parse(CreateRaceDto, { ...valid, archivedAt: null })).rejects.toThrow('validation_failed');
      });
    });
  });

  describe('UpdateRaceDto', () => {
    describe('when only some fields are sent', () => {
      it('keeps the rest undefined', async () => {
        const result = await parse(UpdateRaceDto, { venue: ' Hall  2 ' });

        expect({ ...result }).toEqual({ venue: 'Hall 2' });
      });
    });

    describe('when a sent field is null or invalid', () => {
      it.each([
        ['name', null],
        ['date', 'garbage'],
        ['date', null],
        ['divisions', []],
        ['venue', ''],
      ])('rejects %s=%j', async (key, value) => {
        await expect(parse(UpdateRaceDto, { [key]: value })).rejects.toThrow('validation_failed');
      });
    });

    describe('when the country is normalised', () => {
      it('uppercases it', async () => {
        const result = await parse(UpdateRaceDto, { country: 'de' });

        expect(result.country).toBe('DE');
      });
    });
  });

  describe('ListStaffRacesQueryDto', () => {
    it.each([
      ['true', true],
      ['false', false],
      [undefined, undefined],
    ])('parses includeArchived=%s', async (raw, expected) => {
      const result = await parse(ListStaffRacesQueryDto, { includeArchived: raw }, 'query');

      expect(result.includeArchived).toBe(expected);
    });

    describe('when includeArchived is not a boolean string', () => {
      it('rejects it', async () => {
        await expect(parse(ListStaffRacesQueryDto, { includeArchived: 'yes' }, 'query')).rejects.toThrow(
          'validation_failed',
        );
      });
    });
  });
});

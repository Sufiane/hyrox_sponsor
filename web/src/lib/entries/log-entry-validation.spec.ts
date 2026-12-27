import { validateLogEntry } from './log-entry-validation.ts';
import type { LogEntryFormValues } from './log-entry-validation.ts';

const NOW = new Date('2026-12-27T10:00:00.000Z');

const VALID: LogEntryFormValues = {
  source: 'manual',
  name: 'Hyrox Paris',
  location: 'Paris, France',
  date: '2027-03-14',
  time: '08:00',
  timezone: 'Europe/Paris',
  division: 'SINGLE_OPEN_MEN',
};

function errorsFor(overrides: Partial<LogEntryFormValues>): ReturnType<typeof validateLogEntry> {
  return validateLogEntry({ ...VALID, ...overrides }, NOW);
}

describe('validateLogEntry', () => {
  describe('when everything is valid', () => {
    it('returns no errors', () => {
      expect(errorsFor({})).toEqual({});
    });
  });

  describe('when the name is blank', () => {
    it('flags the name', () => {
      expect(errorsFor({ name: '   ' }).name).toBeDefined();
    });
  });

  describe('when the name is longer than 120 characters', () => {
    it('flags the name', () => {
      expect(errorsFor({ name: 'a'.repeat(121) }).name).toBeDefined();
    });
  });

  describe('when the location is blank', () => {
    it('flags the location', () => {
      expect(errorsFor({ location: '' }).location).toBeDefined();
    });
  });

  describe('when the date is missing', () => {
    it('flags the date', () => {
      expect(errorsFor({ date: '' }).date).toBeDefined();
    });
  });

  describe('when the date is before 2017', () => {
    it('flags the date', () => {
      expect(errorsFor({ date: '2016-12-31' }).date).toBeDefined();
    });
  });

  describe('when the date is more than two years away', () => {
    it('flags the date', () => {
      expect(errorsFor({ date: '2029-01-01' }).date).toBeDefined();
    });
  });

  describe('when the time is missing', () => {
    it('flags the time', () => {
      expect(errorsFor({ time: '' }).time).toBeDefined();
    });
  });

  describe('when the local time does not exist in the zone', () => {
    it('flags the time', () => {
      expect(errorsFor({ date: '2027-03-28', time: '02:30' }).time).toBeDefined();
    });
  });

  describe('when the local time happens twice in the zone', () => {
    it('flags the time', () => {
      expect(errorsFor({ date: '2027-10-31', time: '02:30' }).time).toMatch(/twice/);
    });
  });

  describe('when the timezone is unknown', () => {
    it('flags the timezone', () => {
      expect(errorsFor({ timezone: 'Mars/Base' }).timezone).toBeDefined();
    });
  });

  describe('when the division is not chosen', () => {
    it('flags the division', () => {
      expect(errorsFor({ division: '' }).division).toBeDefined();
    });
  });

  describe('when the division is unknown', () => {
    it('flags the division', () => {
      expect(errorsFor({ division: 'NOPE' }).division).toBeDefined();
    });
  });

  describe('when the race comes from the catalogue', () => {
    it('ignores the manual fields', () => {
      expect(errorsFor({ source: 'catalogue', name: '', location: '', date: '', timezone: '' })).toEqual({});
    });

    it('still checks the division', () => {
      expect(errorsFor({ source: 'catalogue', division: '' }).division).toBeDefined();
    });
  });

  describe('when no catalogue race is chosen', () => {
    it('flags the race', () => {
      expect(errorsFor({ source: 'none' }).race).toBeDefined();
    });
  });
});

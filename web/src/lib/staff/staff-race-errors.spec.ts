import { STAFF_RACE_STALE_CODES, staffRaceErrorMessage } from './staff-race-errors.ts';

const CODES = [
  'race_duplicate',
  'race_not_found',
  'race_has_entries',
  'race_division_in_use',
  'race_archived',
  'race_already_archived',
  'race_not_archived',
  'validation_failed',
  'iana_timezone_invalid',
  'country_invalid',
  'invalid_token',
  'not_authenticated',
  'request_failed',
];

describe('staffRaceErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('maps %s to a specific message', (code) => {
      expect(staffRaceErrorMessage(code)).not.toBe('Something went wrong. Try again.');
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(staffRaceErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(staffRaceErrorMessage('race_duplicate', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('stale codes', () => {
    it('cover missing and wrong-state races', () => {
      expect([...STAFF_RACE_STALE_CODES].sort()).toEqual([
        'race_already_archived',
        'race_archived',
        'race_not_archived',
        'race_not_found',
      ]);
    });
  });
});

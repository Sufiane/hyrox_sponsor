import { COMMON_TIMEZONES, defaultTimezone, isValidTimezone } from './timezone-options.ts';

describe('isValidTimezone', () => {
  describe('when the name is a real IANA zone', () => {
    it('accepts it', () => {
      expect(isValidTimezone('Europe/Paris')).toBe(true);
    });
  });

  describe('when the name is unknown', () => {
    it('rejects it', () => {
      expect(isValidTimezone('Mars/Base')).toBe(false);
    });
  });

  describe('when the name is empty', () => {
    it('rejects it', () => {
      expect(isValidTimezone('')).toBe(false);
    });
  });
});

describe('defaultTimezone', () => {
  it('returns a valid zone', () => {
    expect(isValidTimezone(defaultTimezone())).toBe(true);
  });
});

describe('COMMON_TIMEZONES', () => {
  it('only lists valid zones', () => {
    expect(COMMON_TIMEZONES.every((zone) => isValidTimezone(zone))).toBe(true);
  });
});

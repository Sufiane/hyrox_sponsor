import { checkRaceInstant, fromRaceInstant, toRaceInstant } from './race-instant.ts';

describe('toRaceInstant', () => {
  describe('when the zone observes DST', () => {
    it('uses the summer offset in summer', () => {
      expect(toRaceInstant({ date: '2026-07-04', time: '09:30', timezone: 'Europe/Paris' })).toBe(
        '2026-07-04T09:30:00+02:00',
      );
    });

    it('uses the winter offset in winter', () => {
      expect(toRaceInstant({ date: '2026-01-10', time: '09:30', timezone: 'Europe/Paris' })).toBe(
        '2026-01-10T09:30:00+01:00',
      );
    });

    it('handles negative offsets', () => {
      expect(toRaceInstant({ date: '2026-07-04', time: '08:00', timezone: 'America/New_York' })).toBe(
        '2026-07-04T08:00:00-04:00',
      );
    });
  });

  describe('when the zone is UTC', () => {
    it('uses a zero offset', () => {
      expect(toRaceInstant({ date: '2026-07-04', time: '08:00', timezone: 'UTC' })).toBe('2026-07-04T08:00:00+00:00');
    });
  });

  describe('when the date is invalid', () => {
    it('returns null for a day that does not exist', () => {
      expect(toRaceInstant({ date: '2026-02-30', time: '08:00', timezone: 'UTC' })).toBeNull();
    });

    it('returns null for a malformed date', () => {
      expect(toRaceInstant({ date: 'soon', time: '08:00', timezone: 'UTC' })).toBeNull();
    });
  });

  describe('when the time is invalid', () => {
    it('returns null', () => {
      expect(toRaceInstant({ date: '2026-07-04', time: '25:00', timezone: 'UTC' })).toBeNull();
    });
  });

  describe('when the zone is unknown', () => {
    it('returns null', () => {
      expect(toRaceInstant({ date: '2026-07-04', time: '08:00', timezone: 'Mars/Base' })).toBeNull();
    });
  });

  describe('when the local time happens twice', () => {
    it('returns null in Paris when clocks go back', () => {
      expect(toRaceInstant({ date: '2027-10-31', time: '02:30', timezone: 'Europe/Paris' })).toBeNull();
    });

    it('returns null in New York when clocks go back', () => {
      expect(toRaceInstant({ date: '2027-11-07', time: '01:30', timezone: 'America/New_York' })).toBeNull();
    });

    it('still accepts times outside the repeated hour', () => {
      expect(toRaceInstant({ date: '2027-10-31', time: '08:00', timezone: 'Europe/Paris' })).toBe(
        '2027-10-31T08:00:00+01:00',
      );
    });
  });

  describe('when the local time does not exist', () => {
    it('returns null inside the spring-forward gap', () => {
      expect(toRaceInstant({ date: '2026-03-29', time: '02:30', timezone: 'Europe/Paris' })).toBeNull();
    });
  });
});

describe('fromRaceInstant', () => {
  describe('when the instant is valid', () => {
    it('returns the local date and time in the zone', () => {
      expect(fromRaceInstant('2026-10-10T23:30:00.000Z', 'Europe/Berlin')).toEqual({
        date: '2026-10-11',
        time: '01:30',
      });
    });
  });

  describe('when the instant is invalid', () => {
    it('returns empty parts', () => {
      expect(fromRaceInstant('nope', 'UTC')).toEqual({ date: '', time: '' });
    });
  });
});

describe('checkRaceInstant', () => {
  it('reports the reason for a gap', () => {
    expect(checkRaceInstant({ date: '2026-03-29', time: '02:30', timezone: 'Europe/Paris' })).toEqual({
      ok: false,
      reason: 'gap',
    });
  });

  it('reports the reason for a repeated time', () => {
    expect(checkRaceInstant({ date: '2027-10-31', time: '02:30', timezone: 'Europe/Paris' })).toEqual({
      ok: false,
      reason: 'ambiguous',
    });
  });

  it('reports invalid input', () => {
    expect(checkRaceInstant({ date: 'x', time: '02:30', timezone: 'Europe/Paris' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });
});

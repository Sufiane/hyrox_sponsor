import { formatDeadline } from './format-deadline.ts';

describe('formatDeadline', () => {
  describe('when a time zone is given', () => {
    it('formats in Paris with its abbreviation', () => {
      expect(formatDeadline('2026-12-30T20:14:00.000Z', { timeZone: 'Europe/Paris' })).toBe(
        'Dec 30, 2026, 9:14 PM GMT+1',
      );
    });

    it('formats in New York with its abbreviation', () => {
      expect(formatDeadline('2026-12-30T20:14:00.000Z', { timeZone: 'America/New_York' })).toBe(
        'Dec 30, 2026, 3:14 PM EST',
      );
    });
  });

  describe('when the instant is just after a DST change', () => {
    it('uses the summer abbreviation', () => {
      expect(formatDeadline('2026-03-29T01:30:00.000Z', { timeZone: 'Europe/Paris' })).toBe(
        'Mar 29, 2026, 3:30 AM GMT+2',
      );
    });
  });

  describe('when the ISO string is invalid', () => {
    it('returns the input unchanged', () => {
      expect(formatDeadline('not-a-date')).toBe('not-a-date');
    });
  });
});

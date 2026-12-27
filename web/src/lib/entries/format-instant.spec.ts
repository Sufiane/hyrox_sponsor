import { formatInstant } from './format-instant.ts';

describe('formatInstant', () => {
  describe('when the instant is valid', () => {
    it('shows the day and the time', () => {
      expect(formatInstant('2026-12-27T10:05:00.000Z')).toMatch(/^2[78] December 2026, \d{2}:\d{2}$/);
    });
  });

  describe('when the instant is invalid', () => {
    it('returns an empty string', () => {
      expect(formatInstant('nope')).toBe('');
    });
  });
});

import { waitingDuration } from './staff-waiting.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');

describe('waitingDuration', () => {
  describe('when under an hour', () => {
    it('shows minutes', () => {
      expect(waitingDuration('2026-12-05T11:15:00.000Z', NOW)).toBe('45m');
    });
  });

  describe('when under a day', () => {
    it('shows hours', () => {
      expect(waitingDuration('2026-12-05T09:00:00.000Z', NOW)).toBe('3h');
    });
  });

  describe('when a day or more', () => {
    it('shows days', () => {
      expect(waitingDuration('2026-12-02T12:00:00.000Z', NOW)).toBe('3d');
    });
  });

  describe('when the stamp is in the future', () => {
    it('clamps to zero minutes', () => {
      expect(waitingDuration('2026-12-05T13:00:00.000Z', NOW)).toBe('0m');
    });
  });
});

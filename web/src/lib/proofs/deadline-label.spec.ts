import { deadlineLabel } from './deadline-label.ts';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function at(offsetMs: number): string {
  return new Date(NOW.getTime() + offsetMs).toISOString();
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('deadlineLabel', () => {
  describe('when the deadline has passed', () => {
    it('reports passed', () => {
      expect(deadlineLabel(at(-1), NOW)).toEqual({ text: 'Deadline passed', passed: true });
    });
  });

  describe('when more than a day remains', () => {
    it('shows days and hours', () => {
      expect(deadlineLabel(at(2 * DAY + 5 * HOUR + 1_000), NOW)).toEqual({
        text: '2 days 5 hours left',
        passed: false,
      });
    });

    it('uses singular units', () => {
      expect(deadlineLabel(at(DAY + HOUR), NOW).text).toBe('1 day 1 hour left');
    });
  });

  describe('when less than a day remains', () => {
    it('shows hours and minutes', () => {
      expect(deadlineLabel(at(3 * HOUR + 20 * 60_000), NOW).text).toBe('3 hours 20 minutes left');
    });
  });

  describe('when less than an hour remains', () => {
    it('shows minutes', () => {
      expect(deadlineLabel(at(45 * 60_000), NOW).text).toBe('45 minutes left');
    });
  });

  describe('when less than a minute remains', () => {
    it('shows under a minute', () => {
      expect(deadlineLabel(at(30_000), NOW).text).toBe('Less than a minute left');
    });
  });
});

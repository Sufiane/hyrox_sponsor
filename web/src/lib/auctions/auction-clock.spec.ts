import { clockOffsetMs, countdownAnnouncement, countdownText, remainingMs } from './auction-clock.ts';

const SERVER_NOW = '2999-01-01T12:00:00.000Z';
const SERVER_NOW_MS = Date.parse(SERVER_NOW);

describe('clockOffsetMs', () => {
  describe('when the client clock matches the server', () => {
    it('is half the round trip behind', () => {
      expect(clockOffsetMs(SERVER_NOW, SERVER_NOW_MS, 200)).toBe(100);
    });
  });

  describe('when the client clock is ahead', () => {
    it('is negative', () => {
      expect(clockOffsetMs(SERVER_NOW, SERVER_NOW_MS + 60_000, 0)).toBe(-60_000);
    });
  });

  describe('when the client clock is behind', () => {
    it('is positive', () => {
      expect(clockOffsetMs(SERVER_NOW, SERVER_NOW_MS - 60_000, 0)).toBe(60_000);
    });
  });
});

describe('remainingMs', () => {
  const target = '2999-01-01T12:10:00.000Z';

  describe('when the client clock is ahead of the server', () => {
    it('corrects with the offset', () => {
      const clientNow = SERVER_NOW_MS + 60_000;
      const offset = clockOffsetMs(SERVER_NOW, clientNow, 0);

      expect(remainingMs(target, clientNow, offset)).toBe(600_000);
    });
  });

  describe('when the target has passed', () => {
    it('is negative', () => {
      expect(remainingMs(SERVER_NOW, SERVER_NOW_MS + 5000, 0)).toBe(-5000);
    });
  });
});

describe('countdownText', () => {
  describe('when remaining is zero or negative', () => {
    it.each([0, -1, -60_000])('shows Closing for %i', (ms) => {
      expect(countdownText(ms)).toBe('Closing');
    });
  });

  describe('when remaining is at a unit boundary', () => {
    it.each([
      [9000, '00:09'],
      [59_999, '01m 00s'],
      [60_000, '01m 00s'],
      [725_000, '12m 05s'],
      [3_600_000, '01h 00m'],
      [11_520_000, '03h 12m'],
      [86_400_000, '1d 00h'],
      [183_600_000, '2d 03h'],
    ])('formats %i as %s', (ms, expected) => {
      expect(countdownText(ms)).toBe(expected);
    });
  });
});

describe('countdownAnnouncement', () => {
  describe('when remaining is zero or negative', () => {
    it('is null', () => {
      expect(countdownAnnouncement(0)).toBeNull();
      expect(countdownAnnouncement(-5000)).toBeNull();
    });
  });

  describe('when remaining is on a day or hour mark', () => {
    it('announces it', () => {
      expect(countdownAnnouncement(86_400_000)).toBe('1 day remaining');
      expect(countdownAnnouncement(2 * 86_400_000)).toBe('2 days remaining');
      expect(countdownAnnouncement(3_600_000)).toBe('1 hour remaining');
      expect(countdownAnnouncement(5 * 3_600_000)).toBe('5 hours remaining');
    });
  });

  describe('when remaining is on a minute mark', () => {
    it('announces it', () => {
      expect(countdownAnnouncement(60_000)).toBe('1 minute remaining');
      expect(countdownAnnouncement(300_000)).toBe('5 minutes remaining');
    });
  });

  describe('when remaining is on the 30 or 10 second mark', () => {
    it('announces it', () => {
      expect(countdownAnnouncement(30_000)).toBe('30 seconds remaining');
      expect(countdownAnnouncement(9500)).toBe('10 seconds remaining');
    });
  });

  describe('when remaining is between marks', () => {
    it.each([59_999 + 1000, 125_000, 3_661_000, 90_000_000, 45_000, 20_000, 5000])('is null for %i', (ms) => {
      expect(countdownAnnouncement(ms)).toBeNull();
    });
  });
});

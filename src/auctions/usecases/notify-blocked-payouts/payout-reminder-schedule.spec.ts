import { dueSlot, earliest, elapsedSlots, wholeDaysBetween } from './payout-reminder-schedule';

const DAY = 86_400_000;
const anchor = new Date('2026-12-01T00:00:00Z');

function plus(date: Date, millis: number): Date {
  return new Date(date.getTime() + millis);
}

describe('elapsedSlots', () => {
  describe('when less than one day has passed', () => {
    it('returns zero', () => {
      expect(elapsedSlots(anchor, plus(anchor, DAY - 1))).toBe(0);
    });
  });

  describe('when exactly 7 days have passed', () => {
    it('returns two', () => {
      expect(elapsedSlots(anchor, plus(anchor, 7 * DAY))).toBe(2);
    });
  });

  describe('when more than 30 days have passed', () => {
    it('caps at three', () => {
      expect(elapsedSlots(anchor, plus(anchor, 90 * DAY))).toBe(3);
    });
  });
});

describe('dueSlot', () => {
  describe('when less than one day has passed', () => {
    it('returns null', () => {
      expect(dueSlot(anchor, plus(anchor, DAY - 1), 0)).toBeNull();
    });
  });

  describe('when exactly one day has passed and nothing was sent', () => {
    it('returns slot 1', () => {
      expect(dueSlot(anchor, plus(anchor, DAY), 0)).toBe(1);
    });
  });

  describe('when slot 1 was sent and day 7 is not reached', () => {
    it('returns null', () => {
      expect(dueSlot(anchor, plus(anchor, 6 * DAY), 1)).toBeNull();
    });
  });

  describe('when ticks were down and day 8 is reached with nothing sent', () => {
    it('jumps to slot 2', () => {
      expect(dueSlot(anchor, plus(anchor, 8 * DAY), 0)).toBe(2);
    });
  });

  describe('when day 30 is reached with two sent', () => {
    it('returns slot 3', () => {
      expect(dueSlot(anchor, plus(anchor, 30 * DAY), 2)).toBe(3);
    });
  });

  describe('when three were already sent', () => {
    it('returns null however late it is', () => {
      expect(dueSlot(anchor, plus(anchor, 90 * DAY), 3)).toBeNull();
    });
  });
});

describe('earliest', () => {
  describe('when the list is empty', () => {
    it('returns null', () => {
      expect(earliest([])).toBeNull();
    });
  });

  describe('when there are several dates', () => {
    it('returns the oldest', () => {
      const oldest = plus(anchor, -DAY);

      expect(earliest([anchor, oldest, plus(anchor, DAY)])).toEqual(oldest);
    });
  });
});

describe('wholeDaysBetween', () => {
  describe('when 2.5 days have passed', () => {
    it('floors to two', () => {
      expect(wholeDaysBetween(anchor, plus(anchor, 2.5 * DAY))).toBe(2);
    });
  });
});

import type { IanaTimezone } from '../common/iana-timezone';
import {
  auctionWindow,
  earlierChargeWaitDeadline,
  paymentActionDeadline,
  PRE_OPEN_NUDGE_LEAD_DAYS,
  PRE_OPEN_NUDGE_LEAD_MILLIS,
  proofDeadline,
  proofDeadlineAfterRejection,
} from './auction-window';

const chicago = 'America/Chicago' as IanaTimezone;

describe('auctionWindow', () => {
  describe('when no DST change falls inside the window', () => {
    it('opens at local midnight 12 days before the race day', () => {
      const window = auctionWindow(new Date('2026-11-14T00:00:00Z'), chicago);

      expect(window.openAt.toISOString()).toBe('2026-11-02T06:00:00.000Z');
    });

    it('closes at local midnight 5 days before the race day', () => {
      const window = auctionWindow(new Date('2026-11-14T00:00:00Z'), chicago);

      expect(window.closeAt.toISOString()).toBe('2026-11-09T06:00:00.000Z');
    });
  });

  describe('when the DST change falls inside the window', () => {
    it('keeps both boundaries at local midnight', () => {
      const window = auctionWindow(new Date('2026-11-08T00:00:00Z'), chicago);

      expect(window.openAt.toISOString()).toBe('2026-10-27T05:00:00.000Z');
      expect(window.closeAt.toISOString()).toBe('2026-11-03T06:00:00.000Z');
    });
  });

  describe('when the window crosses a month and year boundary', () => {
    it('counts calendar days', () => {
      const window = auctionWindow(new Date('2027-01-04T00:00:00Z'), 'UTC' as IanaTimezone);

      expect(window.openAt.toISOString()).toBe('2026-12-23T00:00:00.000Z');
      expect(window.closeAt.toISOString()).toBe('2026-12-30T00:00:00.000Z');
    });
  });
});

describe('proofDeadline', () => {
  it('is 48 hours after the race start', () => {
    expect(proofDeadline(new Date('2026-11-14T15:00:00Z')).toISOString()).toBe('2026-11-16T15:00:00.000Z');
  });
});

describe('proofDeadlineAfterRejection', () => {
  describe('when reviewedAt plus 24 hours is later', () => {
    it('extends to the reviewed time plus 24 hours', () => {
      const current = new Date('2026-11-16T15:00:00Z');
      const reviewedAt = new Date('2026-11-17T10:00:00Z');

      expect(proofDeadlineAfterRejection(current, reviewedAt).toISOString()).toBe('2026-11-18T10:00:00.000Z');
    });
  });

  describe('when the deadline is already later', () => {
    it('keeps the current deadline', () => {
      const current = new Date('2026-11-20T15:00:00Z');
      const reviewedAt = new Date('2026-11-17T10:00:00Z');

      expect(proofDeadlineAfterRejection(current, reviewedAt).toISOString()).toBe('2026-11-20T15:00:00.000Z');
    });
  });
});

describe('paymentActionDeadline', () => {
  describe('when the race is more than 24 hours away', () => {
    it('returns now plus 24 hours', () => {
      const deadline = paymentActionDeadline(new Date('2026-11-09T06:00:00Z'), new Date('2026-11-14T15:00:00Z'));

      expect(deadline).toEqual(new Date('2026-11-10T06:00:00Z'));
    });
  });

  describe('when the race starts within 24 hours', () => {
    it('returns the race date', () => {
      const deadline = paymentActionDeadline(new Date('2026-11-14T06:00:00Z'), new Date('2026-11-14T15:00:00Z'));

      expect(deadline).toEqual(new Date('2026-11-14T15:00:00Z'));
    });
  });
});

describe('earlierChargeWaitDeadline', () => {
  describe('when the race is more than 72 hours after creation', () => {
    it('returns creation plus 72 hours', () => {
      const deadline = earlierChargeWaitDeadline(new Date('2026-11-09T06:00:00Z'), new Date('2026-11-14T15:00:00Z'));

      expect(deadline).toEqual(new Date('2026-11-12T06:00:00Z'));
    });
  });

  describe('when the race is sooner than that', () => {
    it('returns the race date', () => {
      const deadline = earlierChargeWaitDeadline(new Date('2026-11-13T06:00:00Z'), new Date('2026-11-14T15:00:00Z'));

      expect(deadline).toEqual(new Date('2026-11-14T15:00:00Z'));
    });
  });

  describe('when both are equal', () => {
    it('returns that instant', () => {
      const deadline = earlierChargeWaitDeadline(new Date('2026-11-11T15:00:00Z'), new Date('2026-11-14T15:00:00Z'));

      expect(deadline).toEqual(new Date('2026-11-14T15:00:00Z'));
    });
  });
});

describe('pre-open nudge lead', () => {
  it('is two days', () => {
    expect(PRE_OPEN_NUDGE_LEAD_DAYS).toBe(2);
  });

  it('is that many days in milliseconds', () => {
    expect(PRE_OPEN_NUDGE_LEAD_MILLIS).toBe(172_800_000);
  });
});

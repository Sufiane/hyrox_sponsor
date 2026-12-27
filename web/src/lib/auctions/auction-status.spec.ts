import { auctionStatusBadgeClass, auctionStatusLabel, formatAuctionTime } from './auction-status.ts';

describe('auctionStatusLabel', () => {
  it.each([
    ['SCHEDULED', 'Upcoming'],
    ['OPEN', 'Open'],
    ['CLOSED', 'Closed'],
  ] as const)('labels %s as %s', (status, label) => {
    expect(auctionStatusLabel(status)).toBe(label);
  });
});

describe('auctionStatusBadgeClass', () => {
  it('uses the success badge for open auctions', () => {
    expect(auctionStatusBadgeClass('OPEN')).toContain('bg-success-bg');
  });
});

describe('formatAuctionTime', () => {
  describe('when the timezone is valid', () => {
    it('formats in that timezone with its abbreviation', () => {
      expect(formatAuctionTime('2999-01-02T12:00:00.000Z', 'UTC')).toBe('2 Jan, 12:00 UTC');
    });
  });

  describe('when the timezone is invalid', () => {
    it('falls back to UTC', () => {
      expect(formatAuctionTime('2999-01-02T12:00:00.000Z', 'Nope/Zone')).toBe('2 Jan, 12:00 UTC');
    });
  });
});

import { athleteId, auctionId, raceId } from '../common/ids';
import { PUBLIC_ENTRY_BASE } from '../public-results/public-entry-where';
import { dirFor, publicAuctionWhere, statusesFor, type AuctionListFilters } from './public-auction-where';

const none: AuctionListFilters = { raceId: null, athleteId: null, zone: null, statuses: ['OPEN', 'SCHEDULED'] };

describe('statusesFor', () => {
  describe('when no filter is given', () => {
    it('returns open and scheduled', () => {
      expect(statusesFor(null)).toEqual(['OPEN', 'SCHEDULED']);
    });
  });

  describe('when a filter is given', () => {
    it.each([
      ['open', ['OPEN']],
      ['scheduled', ['SCHEDULED']],
      ['closed', ['CLOSED']],
    ] as const)('maps %s', (filter, expected) => {
      expect(statusesFor(filter)).toEqual(expected);
    });
  });
});

describe('dirFor', () => {
  it('sorts closed newest first and everything else soonest first', () => {
    expect(dirFor('closed')).toBe('desc');
    expect(dirFor(null)).toBe('asc');
    expect(dirFor('open')).toBe('asc');
    expect(dirFor('scheduled')).toBe('asc');
  });
});

describe('publicAuctionWhere', () => {
  describe('when no optional filter is given', () => {
    it('restricts to public entries and the status set', () => {
      expect(publicAuctionWhere(none, null, 'asc')).toEqual({
        AND: [{ raceEntry: { ...PUBLIC_ENTRY_BASE } }, { status: { in: ['OPEN', 'SCHEDULED'] } }],
      });
    });
  });

  describe('when race, athlete and zone are given', () => {
    it('adds them', () => {
      const where = publicAuctionWhere(
        { ...none, raceId: raceId('race-1'), athleteId: athleteId('athlete-1'), zone: 'ASS' },
        null,
        'asc',
      );

      expect(where).toEqual({
        AND: [
          { raceEntry: { ...PUBLIC_ENTRY_BASE, raceId: 'race-1', athleteId: 'athlete-1' } },
          { status: { in: ['OPEN', 'SCHEDULED'] } },
          { zone: 'ASS' },
        ],
      });
    });
  });

  describe('when a cursor is given', () => {
    const after = { closeAt: new Date('2026-12-01T10:00:00Z'), id: auctionId('auction-5') };

    it('keys after it ascending', () => {
      expect(publicAuctionWhere(none, after, 'asc').AND).toContainEqual({
        OR: [{ closeAt: { gt: after.closeAt } }, { AND: [{ closeAt: after.closeAt }, { id: { gt: after.id } }] }],
      });
    });

    it('keys after it descending', () => {
      expect(publicAuctionWhere(none, after, 'desc').AND).toContainEqual({
        OR: [{ closeAt: { lt: after.closeAt } }, { AND: [{ closeAt: after.closeAt }, { id: { lt: after.id } }] }],
      });
    });
  });
});

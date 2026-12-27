import { auctionListHref, parseAuctionListParams } from './auction-list-url.ts';

describe('parseAuctionListParams', () => {
  describe('when params are valid', () => {
    it('keeps them', () => {
      const search = new URLSearchParams('raceId=r1&athleteId=a1&zone=LEFT_PEC&status=closed&cursor=abc');

      expect(parseAuctionListParams(search)).toEqual({
        raceId: 'r1',
        athleteId: 'a1',
        zone: 'LEFT_PEC',
        status: 'closed',
        cursor: 'abc',
      });
    });
  });

  describe('when status or zone is unknown', () => {
    it('drops them', () => {
      expect(parseAuctionListParams(new URLSearchParams('status=weird&zone=NOSE'))).toEqual({});
    });
  });

  describe('when an id is empty or too long', () => {
    it('drops it', () => {
      const search = new URLSearchParams({ raceId: '', athleteId: 'x'.repeat(65) });

      expect(parseAuctionListParams(search)).toEqual({});
    });
  });
});

describe('auctionListHref', () => {
  describe('when no params are set', () => {
    it('returns the bare path', () => {
      expect(auctionListHref({})).toBe('/auctions');
    });
  });

  describe('when params are set', () => {
    it('builds the query string', () => {
      expect(auctionListHref({ raceId: 'r 1', status: 'open' })).toBe('/auctions?raceId=r+1&status=open');
    });
  });
});

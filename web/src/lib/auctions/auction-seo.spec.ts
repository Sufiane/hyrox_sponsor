import { auctionDescription } from './auction-seo.ts';

describe('auctionDescription', () => {
  describe('when the race has a location', () => {
    it('appends it', () => {
      expect(auctionDescription('Left pec', 'Sam K.', 'Hyrox Berlin', 'Berlin')).toBe(
        'Bid on the Left pec sponsor spot of Sam K. at Hyrox Berlin, Berlin.',
      );
    });
  });

  describe('when the location is blank', () => {
    it('omits it', () => {
      expect(auctionDescription('Left pec', 'Sam K.', 'Hyrox Berlin', '  ')).toBe(
        'Bid on the Left pec sponsor spot of Sam K. at Hyrox Berlin.',
      );
    });
  });
});

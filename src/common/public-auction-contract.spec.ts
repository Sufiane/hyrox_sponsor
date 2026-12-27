import { AuctionStatus } from '@prisma/client';
import {
  PUBLIC_AUCTION_STATUS_FILTERS,
  PUBLIC_AUCTION_STATUSES,
  PUBLIC_ZONE_STATES,
} from '@hyrox-sponsor/shared/public-auction';

describe('public auction shared constants contract', () => {
  describe('when compared with the Prisma AuctionStatus enum', () => {
    it('has the same values', () => {
      expect([...PUBLIC_AUCTION_STATUSES].sort()).toEqual(Object.keys(AuctionStatus).sort());
    });
  });

  describe('when listing the status filters', () => {
    it('is the lowercase form of every status', () => {
      expect([...PUBLIC_AUCTION_STATUS_FILTERS].sort()).toEqual(
        PUBLIC_AUCTION_STATUSES.map((status) => status.toLowerCase()).sort(),
      );
    });
  });

  describe('when listing the zone states', () => {
    it('has the three public states', () => {
      expect([...PUBLIC_ZONE_STATES]).toEqual(['available', 'held', 'sponsored']);
    });
  });
});

import { render, screen } from '@testing-library/svelte';
import { summaryFixture } from './auction-fixtures.ts';
import AuctionStatusBanner from './AuctionStatusBanner.svelte';

describe('AuctionStatusBanner', () => {
  describe('when the phase is scheduled', () => {
    it('shows the opening time', () => {
      render(AuctionStatusBanner, { phase: 'scheduled', auction: summaryFixture({ status: 'SCHEDULED' }) });

      expect(screen.getByRole('status')).toHaveTextContent('Bidding opens 25 Dec, 13:00 CET.');
    });
  });

  describe('when the phase is open', () => {
    it('says bidding is open', () => {
      render(AuctionStatusBanner, { phase: 'open', auction: summaryFixture() });

      expect(screen.getByRole('status')).toHaveTextContent('Bidding is open.');
    });
  });

  describe('when the phase is closing', () => {
    it('says it is closing', () => {
      render(AuctionStatusBanner, { phase: 'closing', auction: summaryFixture() });

      expect(screen.getByRole('status')).toHaveTextContent('Closing. Waiting for the final result.');
    });
  });

  describe('when the phase is closed', () => {
    it('shows the final price when there were bids', () => {
      render(AuctionStatusBanner, { phase: 'closed', auction: summaryFixture({ status: 'CLOSED' }) });

      expect(screen.getByRole('status')).toHaveTextContent('Auction closed. Final price $120.');
    });

    it('says it ended with no bids otherwise', () => {
      render(AuctionStatusBanner, {
        phase: 'closed',
        auction: summaryFixture({ status: 'CLOSED', currentBidCents: null, bidCount: 0 }),
      });

      expect(screen.getByRole('status')).toHaveTextContent('This auction ended with no bids.');
    });
  });

  describe('when the bidder is leading', () => {
    it('says so with the hold reassurance', () => {
      render(AuctionStatusBanner, { phase: 'open', auction: summaryFixture(), standing: 'leading' });

      expect(screen.getByRole('status')).toHaveTextContent('You are the high bidder at $120. Your card has a hold');
    });
  });

  describe('when the bidder was outbid', () => {
    it('says the hold is being released', () => {
      render(AuctionStatusBanner, {
        phase: 'open',
        auction: summaryFixture({ currentBidCents: 12_600 }),
        standing: 'outbid',
        ownAmountCents: 12_000,
      });

      expect(screen.getByRole('status')).toHaveTextContent('You were outbid. Your hold of $120 is being released.');
    });
  });

  describe('when the phase is closed and the bidder had a standing', () => {
    it('shows only the closed message', () => {
      render(AuctionStatusBanner, {
        phase: 'closed',
        auction: summaryFixture({ status: 'CLOSED' }),
        standing: 'leading',
      });

      expect(screen.getByRole('status')).toHaveTextContent('Auction closed. Final price $120.');
    });
  });

  describe('when reconnecting', () => {
    it('adds the reconnecting notice and keeps the state message', () => {
      render(AuctionStatusBanner, { phase: 'open', auction: summaryFixture(), reconnecting: true });

      expect(screen.getByRole('status')).toHaveTextContent('Bidding is open.');
      expect(screen.getByRole('status')).toHaveTextContent('Reconnecting. Showing the last known state.');
    });
  });
});

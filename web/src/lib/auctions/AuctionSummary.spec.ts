import { render, screen } from '@testing-library/svelte';
import { summaryFixture } from './auction-fixtures.ts';
import AuctionSummary from './AuctionSummary.svelte';

describe('AuctionSummary', () => {
  describe('when the auction has bids', () => {
    beforeEach(() => {
      render(AuctionSummary, { auction: summaryFixture(), phase: 'open' });
    });

    it('shows zone, athlete link, race and division', () => {
      expect(screen.getByRole('heading', { name: 'Left pec' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sam K.' })).toHaveAttribute('href', '/athletes/ath_1');
      expect(screen.getByText(/Hyrox Berlin, Berlin/)).toBeInTheDocument();
      expect(screen.getByText(/Singles Open Men/)).toBeInTheDocument();
    });

    it('shows the high bid, bid count and minimum next bid', () => {
      expect(screen.getByText('$120')).toBeInTheDocument();
      expect(screen.getByText('3')).toBeInTheDocument();
      expect(screen.getByText('$126')).toBeInTheDocument();
    });

    it('shows the status as text', () => {
      expect(screen.getByText('Open')).toBeInTheDocument();
    });
  });

  describe('when the auction has no bids', () => {
    it('shows the floor price', () => {
      render(AuctionSummary, {
        auction: summaryFixture({ currentBidCents: null, bidCount: 0, minNextBidCents: 10_000 }),
        phase: 'open',
      });

      expect(screen.getByText('No bids yet, floor $100')).toBeInTheDocument();
    });
  });

  describe('when the minimum next bid is null', () => {
    it('hides the minimum row', () => {
      render(AuctionSummary, { auction: summaryFixture({ status: 'CLOSED', minNextBidCents: null }), phase: 'closed' });

      expect(screen.queryByText('Minimum next bid')).not.toBeInTheDocument();
    });
  });

  describe('when the phase is closing', () => {
    it('shows a Closing badge', () => {
      render(AuctionSummary, { auction: summaryFixture(), phase: 'closing' });

      expect(screen.getByText('Closing')).toBeInTheDocument();
    });
  });
});

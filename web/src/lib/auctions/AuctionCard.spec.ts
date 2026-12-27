import { render, screen } from '@testing-library/svelte';
import { summaryFixture } from './auction-fixtures.ts';
import AuctionCard from './AuctionCard.svelte';

describe('AuctionCard', () => {
  describe('when the auction has bids', () => {
    beforeEach(() => {
      render(AuctionCard, { auction: summaryFixture() });
    });

    it('links to the detail page', () => {
      expect(screen.getByRole('link')).toHaveAttribute('href', '/auctions/auc_1');
    });

    it('shows zone, athlete, race and the high bid', () => {
      expect(screen.getByText('Left pec')).toBeInTheDocument();
      expect(screen.getByText('Sam K.')).toBeInTheDocument();
      expect(screen.getByText(/Hyrox Berlin/)).toBeInTheDocument();
      expect(screen.getByText('$120')).toBeInTheDocument();
    });

    it('shows the status as text and the closing time', () => {
      expect(screen.getByText('Open')).toBeInTheDocument();
      expect(screen.getByText(/^Closes 2 Jan, 13:00/)).toBeInTheDocument();
    });
  });

  describe('when the auction has no bids', () => {
    it('shows the floor price', () => {
      render(AuctionCard, { auction: summaryFixture({ currentBidCents: null, bidCount: 0 }) });

      expect(screen.getByText('No bids, from $100')).toBeInTheDocument();
    });
  });

  describe('when the auction is scheduled', () => {
    it('shows the opening time', () => {
      render(AuctionCard, { auction: summaryFixture({ status: 'SCHEDULED', currentBidCents: null }) });

      expect(screen.getByText('Upcoming')).toBeInTheDocument();
      expect(screen.getByText(/^Opens 25 Dec/)).toBeInTheDocument();
    });
  });

  describe('when the auction is closed', () => {
    it('shows the closed time', () => {
      render(AuctionCard, { auction: summaryFixture({ status: 'CLOSED' }) });

      expect(screen.getByText('Closed')).toBeInTheDocument();
      expect(screen.getByText(/^Closed 2 Jan/)).toBeInTheDocument();
    });
  });
});

import { render, screen } from '@testing-library/svelte';
import { bidFixture, detailFixture } from './auction-fixtures.ts';
import BidHistory from './BidHistory.svelte';

describe('BidHistory', () => {
  describe('when there are no bids', () => {
    it('shows the empty state', () => {
      render(BidHistory, { bids: [], truncated: false });

      expect(screen.getByText('No bids yet')).toBeInTheDocument();
    });
  });

  describe('when there are bids', () => {
    beforeEach(() => {
      render(BidHistory, { bids: detailFixture().bids, truncated: false });
    });

    it('lists them in the given order with masked labels', () => {
      const rows = screen.getAllByRole('listitem');

      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent('$120');
      expect(rows[0]).toHaveTextContent('Bidder #3');
      expect(rows[2]).toHaveTextContent('Bidder #1');
    });

    it('badges only the leading bid', () => {
      expect(screen.getAllByText('Leading')).toHaveLength(1);
    });

    it('shows no truncation note', () => {
      expect(screen.queryByText(/most recent bids/)).not.toBeInTheDocument();
    });
  });

  describe('when the history is truncated', () => {
    it('says how many bids are shown', () => {
      render(BidHistory, { bids: [bidFixture()], truncated: true });

      expect(screen.getByText('Showing the 1 most recent bids.')).toBeInTheDocument();
    });
  });

  describe('when a bid matches the own bid', () => {
    it('badges it as You', () => {
      render(BidHistory, {
        bids: detailFixture().bids,
        truncated: false,
        ownMatch: (bid) => bid.amountCents === 11_000,
      });

      expect(screen.getAllByText('You')).toHaveLength(1);
      expect(screen.getByText('You').closest('li')).toHaveTextContent('Bidder #2');
    });
  });
});

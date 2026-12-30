import { render, screen } from '@testing-library/svelte';
import BidRow from './BidRow.svelte';
import { bidItemFixture } from './portal-fixtures.ts';

describe('BidRow', () => {
  describe('when the bidder is leading', () => {
    beforeEach(() => {
      render(BidRow, { props: { item: bidItemFixture({ myBidCents: 12_000, currentBidCents: 12_000 }) } });
    });

    it('links to the detail page as a single tab stop', () => {
      expect(screen.getAllByRole('link')).toHaveLength(1);
      expect(screen.getByRole('link')).toHaveAttribute('href', '/bidder/bids/auc_1');
      expect(screen.getByRole('link').className).toContain('min-h-11');
    });

    it('shows zone, athlete, race, bids and standing', () => {
      expect(screen.getByText('Left pec')).toBeInTheDocument();
      expect(screen.getByText('Sam K.')).toBeInTheDocument();
      expect(screen.getByText(/Hyrox Berlin/)).toBeInTheDocument();
      expect(screen.getByText('$120')).toBeInTheDocument();
      expect(screen.getByText(/current \$120/)).toBeInTheDocument();
      expect(screen.getByText('Leading')).toBeInTheDocument();
    });

    it('shows no proof or dispute chips', () => {
      expect(screen.queryByText('Proof approved')).not.toBeInTheDocument();
    });
  });

  describe('when the bid was refunded with no proof submitted', () => {
    beforeEach(() => {
      render(BidRow, {
        props: { item: bidItemFixture({ standing: 'refunded', proofState: 'none', disputeState: null }) },
      });
    });

    it('shows no proof chip', () => {
      expect(screen.queryByText('Waiting for proof')).toBeNull();
    });
  });

  describe('when the bidder won with proof and a dispute', () => {
    it('shows both chips', () => {
      render(BidRow, {
        props: { item: bidItemFixture({ standing: 'won', proofState: 'approved', disputeState: 'disputed' }) },
      });

      expect(screen.getByText('Won')).toBeInTheDocument();
      expect(screen.getByText('Proof approved')).toBeInTheDocument();
      expect(screen.getByText('Disputed')).toBeInTheDocument();
    });
  });

  describe('when there is no current price', () => {
    it('omits it', () => {
      render(BidRow, { props: { item: bidItemFixture({ currentBidCents: null }) } });

      expect(screen.queryByText(/current/)).not.toBeInTheDocument();
    });
  });
});

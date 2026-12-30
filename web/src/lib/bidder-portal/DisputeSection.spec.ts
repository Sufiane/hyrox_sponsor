import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { BidderDisputeState } from '@hyrox-sponsor/shared/bidder-portal';
import DisputeSection from './DisputeSection.svelte';
import { disputeFixture } from './portal-fixtures.ts';

const RAISE_OK = { ok: true as const, value: { disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' as const } };

function renderSection(props: Partial<Parameters<typeof render<typeof DisputeSection>>[1]> = {}): void {
  render(DisputeSection, {
    props: {
      dispute: null,
      canRaiseDispute: false,
      raise: vi.fn().mockResolvedValue(RAISE_OK),
      onraised: vi.fn().mockResolvedValue(true),
      onrefresh: vi.fn().mockResolvedValue(true),
      onsignedout: vi.fn(),
      ...props,
    },
  });
}

describe('DisputeSection', () => {
  describe('when a dispute can be raised', () => {
    it('shows the form', () => {
      renderSection({ canRaiseDispute: true });

      expect(screen.getByLabelText('What went wrong?')).toBeInTheDocument();
    });

    it('moves focus to the status region after raising', async () => {
      renderSection({ canRaiseDispute: true });
      await userEvent.type(screen.getByLabelText('What went wrong?'), 'bad');
      await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));

      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
    });
  });

  describe('when the server says a dispute is already open', () => {
    const conflict = { ok: false as const, status: 409, code: 'dispute_already_open' };

    describe('and the refresh succeeds', () => {
      it('shows a notice in the status region', async () => {
        renderSection({ canRaiseDispute: true, raise: vi.fn().mockResolvedValue(conflict) });
        await userEvent.type(screen.getByLabelText('What went wrong?'), 'bad');
        await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));

        await waitFor(() =>
          expect(screen.getByRole('status')).toHaveTextContent('A dispute is already open for this auction.'),
        );
      });
    });

    describe('and the refresh fails', () => {
      it('keeps the form, shows an alert and retries', async () => {
        const onrefresh = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        renderSection({ canRaiseDispute: true, raise: vi.fn().mockResolvedValue(conflict), onrefresh });
        await userEvent.type(screen.getByLabelText('What went wrong?'), 'bad');
        await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));

        expect(await screen.findByText(/could not refresh/)).toBeInTheDocument();
        expect(screen.getByLabelText('What went wrong?')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryByText(/could not refresh/)).not.toBeInTheDocument());
        expect(onrefresh).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('status')).toHaveTextContent('already open');
      });
    });
  });

  describe('when raising succeeds but the refresh fails', () => {
    it('shows an inline alert with retry', async () => {
      renderSection({ canRaiseDispute: true, onraised: vi.fn().mockResolvedValue(false) });
      await userEvent.type(screen.getByLabelText('What went wrong?'), 'bad');
      await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));

      expect(await screen.findByText(/could not refresh/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  describe('when a dispute cannot be raised and none exists', () => {
    it('explains why and shows no form', () => {
      renderSection();

      expect(screen.getByRole('status')).toHaveTextContent('once the proof is approved');
      expect(screen.queryByLabelText('What went wrong?')).not.toBeInTheDocument();
    });
  });

  describe.each<[BidderDisputeState, string]>([
    ['disputed', 'Your dispute is open and payout is paused.'],
    ['under_arbitration', 'Staff are reviewing both sides of your dispute.'],
    ['resolved_refunded', 'Staff upheld your dispute and refunded you.'],
    ['resolved_upheld', 'Staff reviewed your dispute and kept the sale in place.'],
  ])('when the dispute is %s', (state, text) => {
    it('shows the state text and dates', () => {
      renderSection({
        dispute: disputeFixture({
          state,
          resolvedAt: state.startsWith('resolved') ? '2999-01-09T10:00:00.000Z' : null,
        }),
      });

      expect(screen.getByRole('status')).toHaveTextContent(text);
      expect(screen.getByRole('status')).toHaveTextContent('Raised on 5 Jan 2999');
    });
  });

  describe('when the dispute is resolved', () => {
    it('shows the resolution date', () => {
      renderSection({ dispute: disputeFixture({ state: 'resolved_upheld', resolvedAt: '2999-01-09T10:00:00.000Z' }) });

      expect(screen.getByRole('status')).toHaveTextContent('resolved on 9 Jan 2999');
    });
  });
});

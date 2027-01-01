import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { BidderSession } from '../bidder/bidder-session.ts';
import { summaryFixture } from './auction-fixtures.ts';
import type { AuctionPhase } from './auction-phase.ts';
import type { BidApi, PlaceBidResponse } from './bid-api.ts';
import BidForm from './BidForm.svelte';
import { createOwnBidMemory } from './own-bid-memory.ts';
import type { BidStanding, OwnBidMemory } from './own-bid-memory.ts';

vi.mock('../bidder/GuestCardCapture.svelte', async () => ({
  default: (await import('./GuestCardCaptureStub.test.svelte')).default,
}));

const PLACED: PlaceBidResponse = {
  bidId: 'bid_9',
  auctionId: 'auc_1',
  amountCents: 12_600,
  status: 'LEADING',
  placedAt: '2999-01-01T12:00:05.000Z',
  closeAt: '2999-01-02T12:00:00.000Z',
  minimumNextBidCents: 13_300,
};

describe('BidForm', () => {
  let placeBid: Mock<BidApi['placeBid']>;
  let tokenStore: BidderSession['tokenStore'];
  let tokenValue: string | null;
  let memory: OwnBidMemory;
  let onplaced: Mock<(response: PlaceBidResponse) => void>;
  let onrefresh: Mock<() => void>;
  let onreset: Mock<() => void>;

  function renderForm(
    options: { phase?: AuctionPhase; standing?: BidStanding; minNextBidCents?: number | null } = {},
  ): ReturnType<typeof render> {
    return render(BidForm, {
      auction: summaryFixture({
        minNextBidCents: options.minNextBidCents === undefined ? 12_600 : options.minNextBidCents,
      }),
      phase: options.phase ?? 'open',
      standing: options.standing ?? 'none',
      bidApi: { placeBid },
      session: {
        api: {
          createSetupIntent: vi.fn(),
          reissueToken: vi.fn(),
          requestRecovery: vi.fn(),
          redeemRecovery: vi.fn(),
          exportData: vi.fn(),
        },
        tokenStore,
        stripeLoader: vi.fn(),
      },
      memory,
      onplaced,
      onrefresh,
      onreset,
    });
  }

  function readyCard(): void {
    tokenValue = 'tok.en';
    memory.setCardReady(true);
  }

  function amountInput(): HTMLInputElement {
    return screen.getByLabelText('Your bid (USD)');
  }

  beforeEach(() => {
    tokenValue = null;
    placeBid = vi.fn<BidApi['placeBid']>().mockResolvedValue({ ok: true, value: PLACED });
    tokenStore = {
      get: vi.fn(() => tokenValue),
      set: vi.fn(),
      clear: vi.fn(() => {
        tokenValue = null;
      }),
    };
    memory = createOwnBidMemory(null);
    onplaced = vi.fn<(response: PlaceBidResponse) => void>();
    onrefresh = vi.fn<() => void>();
    onreset = vi.fn<() => void>();
  });

  describe.each([
    ['scheduled', 'Bidding has not opened yet.'],
    ['closing', 'Bidding is closing. No new bids.'],
    ['closed', 'Bidding is closed.'],
  ] as const)('when the phase is %s', (phase, note) => {
    beforeEach(() => {
      readyCard();
      renderForm({ phase });
    });

    it('shows a note and neither form nor card capture', () => {
      expect(screen.getByText(note)).toBeInTheDocument();
      expect(screen.queryByLabelText('Your bid (USD)')).not.toBeInTheDocument();
      expect(screen.queryByTestId('capture-stub')).not.toBeInTheDocument();
    });
  });

  describe('when there is no saved card', () => {
    beforeEach(() => {
      renderForm();
    });

    it('shows the card capture and no amount field', () => {
      expect(screen.getByTestId('capture-stub')).toBeInTheDocument();
      expect(screen.queryByLabelText('Your bid (USD)')).not.toBeInTheDocument();
    });

    it('says saving a card is not a charge', () => {
      expect(screen.getByText(/Saving a card does not charge it/)).toBeInTheDocument();
    });

    describe('when the card is saved', () => {
      beforeEach(async () => {
        await userEvent.click(screen.getByRole('button', { name: 'save card stub' }));
      });

      it('reveals the amount step and remembers the card', () => {
        expect(amountInput()).toBeInTheDocument();
        expect(memory.isCardReady()).toBe(true);
      });
    });
  });

  describe('when the card is saved', () => {
    beforeEach(() => {
      readyCard();
      renderForm();
    });

    it('prefills the minimum next bid', () => {
      expect(amountInput()).toHaveValue('126');
      expect(screen.getByText(/Minimum \$126\./)).toBeInTheDocument();
    });

    it('labels the submit button with the amount', () => {
      expect(screen.getByRole('button', { name: 'Place $126 bid' })).toBeInTheDocument();
    });

    it('renders the hold disclosure before the submit button', () => {
      const heading = screen.getByRole('heading', { name: 'This places a hold, not a charge' });
      const submit = screen.getByRole('button', { name: 'Place $126 bid' });

      expect(heading.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByRole('group', { name: 'This places a hold, not a charge' })).toHaveTextContent('$126');
    });

    it('updates the disclosure and label as the amount changes', async () => {
      await userEvent.clear(amountInput());
      await userEvent.type(amountInput(), '140.50');

      expect(screen.getByRole('button', { name: 'Place $140.50 bid' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: /hold/ })).toHaveTextContent('$140.50');
    });

    it('offers a way to switch email', () => {
      expect(screen.getByRole('button', { name: 'Not you? Use another email' })).toBeInTheDocument();
    });

    describe('when the guest uses another email', () => {
      beforeEach(async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Not you? Use another email' }));
      });

      it('forgets the own bids and tells the page', () => {
        expect(memory.getBid('auc_1')).toBeNull();
        expect(onreset).toHaveBeenCalledTimes(1);
      });

      it('clears the token and shows the card capture again', () => {
        expect(tokenStore.clear).toHaveBeenCalled();
        expect(memory.isCardReady()).toBe(false);
        expect(screen.getByTestId('capture-stub')).toBeInTheDocument();
      });
    });
  });

  describe('when the saved flag has no token', () => {
    it('shows the card capture', () => {
      memory.setCardReady(true);
      renderForm();

      expect(screen.getByTestId('capture-stub')).toBeInTheDocument();
    });
  });

  describe('when the amount is invalid', () => {
    beforeEach(() => {
      readyCard();
      renderForm();
    });

    it.each([
      ['100', 'Your bid must be at least $126.'],
      ['abc', 'Enter a bid amount in dollars, like 130 or 130.50.'],
      ['1000001', 'The maximum bid is $1,000,000.'],
    ])('rejects %j without a request', async (text, message) => {
      await userEvent.clear(amountInput());
      await userEvent.type(amountInput(), text);
      await userEvent.click(screen.getByRole('button', { name: /Place .*bid|Place bid/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(amountInput()).toHaveAttribute('aria-invalid', 'true');
      expect(placeBid).not.toHaveBeenCalled();
    });

    it('moves focus to the alert', async () => {
      await userEvent.clear(amountInput());
      await userEvent.click(screen.getByRole('button', { name: 'Place bid' }));

      await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    });
  });

  describe('when the bid minimum button is used', () => {
    it('restores the minimum', async () => {
      readyCard();
      renderForm();
      await userEvent.clear(amountInput());
      await userEvent.type(amountInput(), '500');
      await userEvent.click(screen.getByRole('button', { name: 'Bid minimum' }));

      expect(amountInput()).toHaveValue('126');
    });
  });

  describe('when submitting', () => {
    let resolveBid: (value: Awaited<ReturnType<BidApi['placeBid']>>) => void;

    beforeEach(async () => {
      readyCard();
      placeBid.mockReturnValue(new Promise((resolve) => (resolveBid = resolve)));
      renderForm();
      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));
    });

    it('disables the button, marks the form busy and sends one request', async () => {
      expect(screen.getByRole('button', { name: 'Placing bid…' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Placing bid…' }).closest('form')).toHaveAttribute('aria-busy', 'true');
      expect(placeBid).toHaveBeenCalledTimes(1);
      expect(placeBid).toHaveBeenCalledWith({
        auctionId: 'auc_1',
        amountCents: 12_600,
        token: 'tok.en',
        fallbackTosVersion: null,
      });

      resolveBid({ ok: true, value: PLACED });
      await waitFor(() => expect(onplaced).toHaveBeenCalled());
    });
  });

  describe('when the bid succeeds', () => {
    beforeEach(async () => {
      readyCard();
      renderForm();
      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));
    });

    it('reports it, remembers the own bid and confirms', async () => {
      await waitFor(() => expect(onplaced).toHaveBeenCalledWith(PLACED));

      expect(memory.getBid('auc_1')).toEqual({ amountCents: 12_600, placedAt: PLACED.placedAt });
      expect(screen.getByRole('status')).toHaveTextContent('Bid placed. You are the high bidder at $126.');
    });
  });

  describe('when the fallback consent box is checked', () => {
    it('sends the tos version', async () => {
      readyCard();
      renderForm();
      await userEvent.click(screen.getByRole('checkbox'));
      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));

      expect(placeBid).toHaveBeenCalledWith(expect.objectContaining({ fallbackTosVersion: '2026-12-03-draft' }));
    });
  });

  describe('when an error is shown', () => {
    it('points the amount field at the error element', async () => {
      readyCard();
      renderForm();

      expect(amountInput()).toHaveAttribute('aria-describedby', 'bid-hint');

      await userEvent.clear(amountInput());
      await userEvent.click(screen.getByRole('button', { name: 'Place bid' }));
      await screen.findByRole('alert');

      expect(amountInput()).toHaveAttribute('aria-describedby', 'bid-hint bid-error');
      expect(screen.getByRole('alert')).toHaveAttribute('id', 'bid-error');
    });
  });

  describe('when the bid succeeds and the form is replaced', () => {
    it('moves focus to the status message', async () => {
      readyCard();

      const view = renderForm();

      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));
      await view.rerender({ standing: 'leading' } as never);

      await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
    });
  });

  describe('when the consent box is unchecked', () => {
    it('sends no tos version', async () => {
      readyCard();
      renderForm();

      expect(screen.getByRole('checkbox')).not.toBeChecked();

      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));

      expect(placeBid).toHaveBeenCalledWith(expect.objectContaining({ fallbackTosVersion: null }));
    });
  });

  describe('when the api rejects the bid', () => {
    beforeEach(() => {
      readyCard();
    });

    async function submitFailing(code: string, status: number): Promise<void> {
      placeBid.mockResolvedValue({ ok: false, status, code });
      renderForm();
      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));
    }

    describe('with a refresh error', () => {
      it('asks the page to refresh and shows the message', async () => {
        await submitFailing('bid_below_minimum', 400);

        expect(await screen.findByRole('alert')).toHaveTextContent('The minimum bid changed');
        expect(onrefresh).toHaveBeenCalled();
        expect(amountInput()).toHaveValue('126');
      });
    });

    describe('with already_leading', () => {
      it('says the bidder already holds the high bid', async () => {
        await submitFailing('already_leading', 409);

        expect(await screen.findByRole('alert')).toHaveTextContent('You already hold the high bid.');
        expect(onrefresh).not.toHaveBeenCalled();
      });
    });

    describe('with card_declined', () => {
      it('says the bid was not placed and keeps the form', async () => {
        await submitFailing('card_declined', 402);

        expect(await screen.findByRole('alert')).toHaveTextContent('Your card was declined. The bid was not placed.');
        expect(amountInput()).toBeInTheDocument();
      });
    });

    describe('with self_bid_not_allowed', () => {
      it('explains', async () => {
        await submitFailing('self_bid_not_allowed', 403);

        expect(await screen.findByRole('alert')).toHaveTextContent('You cannot bid on your own spot.');
      });
    });

    describe('with a retryable error', () => {
      it('keeps the form so the guest can retry', async () => {
        await submitFailing('stripe_unavailable', 502);

        expect(await screen.findByRole('alert')).toHaveTextContent('payment provider is unavailable');
        expect(screen.getByRole('button', { name: 'Place $126 bid' })).toBeEnabled();
      });
    });

    describe('with a throttle', () => {
      it('tells the guest to wait', async () => {
        await submitFailing('x', 429);

        expect(await screen.findByRole('alert')).toHaveTextContent('Wait a minute');
      });
    });

    describe('with needs_card', () => {
      it('keeps the own bids', async () => {
        memory.setBid('auc_1', { amountCents: 1, placedAt: 'x' });
        await submitFailing('bidder_token_required', 401);
        await screen.findByRole('alert');

        expect(memory.getBid('auc_1')).not.toBeNull();
        expect(onreset).not.toHaveBeenCalled();
      });

      it('clears the token and goes back to the card step', async () => {
        await submitFailing('bidder_token_required', 401);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(tokenStore.clear).toHaveBeenCalled();
        expect(memory.isCardReady()).toBe(false);
        expect(screen.getByTestId('capture-stub')).toBeInTheDocument();
      });
    });

    it('moves focus to the alert', async () => {
      await submitFailing('card_declined', 402);

      await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    });
  });

  describe('when the token expired before submitting', () => {
    it('goes back to the card step without a request', async () => {
      readyCard();
      renderForm();
      tokenValue = null;
      await userEvent.click(screen.getByRole('button', { name: 'Place $126 bid' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Your session expired');
      expect(placeBid).not.toHaveBeenCalled();
      expect(screen.getByTestId('capture-stub')).toBeInTheDocument();
    });
  });

  describe('when the bidder is leading', () => {
    it('hides the amount form and says so', () => {
      readyCard();
      renderForm({ standing: 'leading' });

      expect(screen.queryByLabelText('Your bid (USD)')).not.toBeInTheDocument();
      expect(screen.getByText(/You hold the high bid/)).toBeInTheDocument();
    });
  });

  describe('when the minimum rises after an outbid', () => {
    it('follows the new minimum while the amount is untouched', async () => {
      readyCard();

      const view = renderForm({ standing: 'outbid' });

      await view.rerender({
        auction: summaryFixture({ minNextBidCents: 13_300 }),
        phase: 'open',
        standing: 'outbid',
        bidApi: { placeBid },
        session: {
          api: {
            createSetupIntent: vi.fn(),
            reissueToken: vi.fn(),
            requestRecovery: vi.fn(),
            redeemRecovery: vi.fn(),
          },
          tokenStore,
          stripeLoader: vi.fn(),
        },
        memory,
        onplaced,
        onrefresh,
      });

      expect(amountInput()).toHaveValue('133');
    });
  });
});

import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { BidderApi } from './bidder-api.ts';
import type { BidderTokenStore } from './bidder-token-store.ts';
import GuestCardCapture from './GuestCardCapture.svelte';
import type { CardElementLike, StripeClient, StripeLoader } from './stripe-loader.ts';

const REISSUED = {
  bidderToken: 'n.e.w',
  bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z',
};

const SETUP = {
  clientSecret: 'seti_secret',
  bidderToken: 'a.b.c',
  bidderTokenExpiresAt: '2026-11-18T00:00:00.000Z',
};

describe('GuestCardCapture', () => {
  let createSetupIntent: Mock<BidderApi['createSetupIntent']>;
  let reissueToken: Mock<BidderApi['reissueToken']>;
  let requestRecovery: Mock<BidderApi['requestRecovery']>;
  let redeemRecovery: Mock<BidderApi['redeemRecovery']>;
  let tokenStore: BidderTokenStore;
  let card: CardElementLike;
  let saveCard: Mock<StripeClient['saveCard']>;
  let stripeLoader: Mock<StripeLoader>;

  async function submitEmail(): Promise<void> {
    await userEvent.type(screen.getByLabelText('Email'), 'guest@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  }

  async function saveTheCard(): Promise<void> {
    await submitEmail();
    await userEvent.click(await screen.findByRole('button', { name: 'Save card' }));
  }

  let onsaved: Mock<() => void>;

  function renderComponent(): ReturnType<typeof render> {
    return render(GuestCardCapture, {
      api: { createSetupIntent, reissueToken, requestRecovery, redeemRecovery, exportData: vi.fn() },
      stripeLoader,
      tokenStore,
      onsaved,
    });
  }

  beforeEach(() => {
    onsaved = vi.fn<() => void>();
    createSetupIntent = vi.fn<BidderApi['createSetupIntent']>().mockResolvedValue({ ok: true, value: SETUP });
    reissueToken = vi.fn<BidderApi['reissueToken']>().mockResolvedValue({ ok: true, value: REISSUED });
    requestRecovery = vi
      .fn<BidderApi['requestRecovery']>()
      .mockResolvedValue({ ok: true, value: { status: 'recovery_pending' } });
    redeemRecovery = vi.fn<BidderApi['redeemRecovery']>();
    let stored: string | null = null;
    tokenStore = {
      get: vi.fn(() => stored),
      set: vi.fn((token: string) => {
        stored = token;
      }),
      clear: vi.fn(),
    };
    card = { mount: vi.fn(), destroy: vi.fn() };
    saveCard = vi.fn<StripeClient['saveCard']>().mockResolvedValue({ ok: true, brand: 'visa', last4: '4242' });
    stripeLoader = vi.fn<StripeLoader>().mockResolvedValue({ createCardElement: () => card, saveCard });
  });

  describe('when the guest submits an email', () => {
    it('calls the setup endpoint with the email and stored token', async () => {
      vi.mocked(tokenStore.get).mockReturnValue('old.tok.en');
      renderComponent();

      await submitEmail();

      await waitFor(() => expect(createSetupIntent).toHaveBeenCalledWith('guest@example.com', 'old.tok.en'));
    });

    it('stores the returned token', async () => {
      renderComponent();

      await submitEmail();

      await waitFor(() => expect(tokenStore.set).toHaveBeenCalledWith('a.b.c', '2026-11-18T00:00:00.000Z'));
    });

    it('mounts the card element and offers to save', async () => {
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('button', { name: 'Save card' })).toBeInTheDocument();
      expect(card.mount).toHaveBeenCalledWith(screen.getByTestId('card-element'));
    });
  });

  describe('when the card is saved', () => {
    it('shows the brand and last four digits', async () => {
      renderComponent();
      await submitEmail();

      await userEvent.click(await screen.findByRole('button', { name: 'Save card' }));

      expect(await screen.findByText('Card saved: visa ending 4242')).toBeInTheDocument();
      expect(saveCard).toHaveBeenCalledWith(card, 'seti_secret');
    });

    it('exchanges the setup token for a fresh one', async () => {
      renderComponent();
      await saveTheCard();

      await waitFor(() => expect(reissueToken).toHaveBeenCalledWith('seti_secret', 'a.b.c'));
      expect(tokenStore.set).toHaveBeenLastCalledWith('n.e.w', '2026-11-29T00:00:00.000Z');
    });
  });

  describe('when the card is saved and the token exchanged', () => {
    it('calls onsaved exactly once', async () => {
      renderComponent();

      await saveTheCard();
      await screen.findByText('Card saved: visa ending 4242');

      expect(onsaved).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the card is declined', () => {
    it('does not call onsaved', async () => {
      saveCard.mockResolvedValueOnce({ ok: false, message: 'Your card was declined.' });
      renderComponent();

      await saveTheCard();
      await screen.findByRole('alert');

      expect(onsaved).not.toHaveBeenCalled();
    });
  });

  describe('when the component unmounts before the token exchange finishes', () => {
    it('does not call onsaved', async () => {
      let release: (value: Awaited<ReturnType<BidderApi['reissueToken']>>) => void = () => undefined;

      reissueToken.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));

      const view = renderComponent();

      await saveTheCard();
      await waitFor(() => expect(reissueToken).toHaveBeenCalled());
      view.unmount();
      release({ ok: true, value: REISSUED });
      await Promise.resolve();

      expect(onsaved).not.toHaveBeenCalled();
    });
  });

  describe('when the token exchange is pending', () => {
    beforeEach(() => {
      reissueToken.mockReturnValue(new Promise(() => undefined));
    });

    it('shows progress without the saved summary', async () => {
      renderComponent();
      await saveTheCard();

      expect(await screen.findByRole('status')).toHaveTextContent('Finishing up…');
      expect(screen.queryByText(/Card saved/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    });
  });

  describe('when the token exchange is rejected', () => {
    beforeEach(() => {
      reissueToken.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });
    });

    it('shows the terminal message with no retry', async () => {
      renderComponent();
      await saveTheCard();

      expect(await screen.findByRole('alert')).toHaveTextContent('already has a saved card');
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    });
  });

  describe('when the token exchange fails', () => {
    beforeEach(() => {
      reissueToken.mockResolvedValueOnce({ ok: false, status: 502, code: 'stripe_unavailable' });
    });

    it('says the card is saved and offers a retry', async () => {
      renderComponent();
      await saveTheCard();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your card is saved, but we could not finish signing you in.',
      );
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('keeps the setup token', async () => {
      renderComponent();
      await saveTheCard();
      await screen.findByRole('alert');

      expect(tokenStore.set).toHaveBeenCalledTimes(1);
      expect(tokenStore.get()).toBe('a.b.c');
    });

    it('retry only repeats the exchange with the setup token', async () => {
      renderComponent();
      await saveTheCard();

      await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(reissueToken).toHaveBeenCalledTimes(2));
      expect(reissueToken).toHaveBeenLastCalledWith('seti_secret', 'a.b.c');
      expect(createSetupIntent).toHaveBeenCalledTimes(1);
      expect(saveCard).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Card saved: visa ending 4242')).toBeInTheDocument();
    });
  });

  describe('when the exchange returns card_not_saved', () => {
    beforeEach(() => {
      reissueToken.mockResolvedValueOnce({ ok: false, status: 409, code: 'card_not_saved' });
    });

    it('shows the decline message and offers a retry', async () => {
      renderComponent();
      await saveTheCard();

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not save this card. Try a different card.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.queryByText(/Card saved/)).not.toBeInTheDocument();
    });

    it('retry requests a fresh setup intent', async () => {
      renderComponent();
      await saveTheCard();

      await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(createSetupIntent).toHaveBeenCalledTimes(2));
      expect(reissueToken).toHaveBeenCalledTimes(1);
      expect(card.destroy).toHaveBeenCalled();
    });
  });

  describe('when the exchange returns setup_intent_not_succeeded', () => {
    beforeEach(() => {
      reissueToken.mockResolvedValueOnce({ ok: false, status: 409, code: 'setup_intent_not_succeeded' });
    });

    it('shows the confirmation message and offers a retry', async () => {
      renderComponent();
      await saveTheCard();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your card is still being confirmed. Try again in a moment.',
      );
      expect(screen.getByRole('alert')).not.toHaveTextContent('Your card is saved');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('retry only repeats the exchange', async () => {
      renderComponent();
      await saveTheCard();

      await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(reissueToken).toHaveBeenCalledTimes(2));
      expect(createSetupIntent).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Card saved: visa ending 4242')).toBeInTheDocument();
    });
  });

  describe('when the component unmounts while the card is confirming', () => {
    let resolveSave: (value: Awaited<ReturnType<StripeClient['saveCard']>>) => void;

    beforeEach(() => {
      resolveSave = (): void => undefined;
      saveCard.mockReturnValue(
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
      );
    });

    describe('and the card is saved', () => {
      it('still exchanges and stores the new token', async () => {
        const { unmount } = renderComponent();
        await saveTheCard();
        await waitFor(() => expect(saveCard).toHaveBeenCalled());

        unmount();
        resolveSave({ ok: true, brand: 'visa', last4: '4242' });

        await waitFor(() => expect(reissueToken).toHaveBeenCalledWith('seti_secret', 'a.b.c'));
        await waitFor(() => expect(tokenStore.set).toHaveBeenLastCalledWith('n.e.w', '2026-11-29T00:00:00.000Z'));
      });
    });

    describe('and the card is declined', () => {
      it('skips the exchange', async () => {
        const { unmount } = renderComponent();
        await saveTheCard();
        await waitFor(() => expect(saveCard).toHaveBeenCalled());

        unmount();
        resolveSave({ ok: false, message: 'Your card was declined.' });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(reissueToken).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the component unmounts while the token exchange is pending', () => {
    it('still stores the new token', async () => {
      let resolveReissue: (value: Awaited<ReturnType<BidderApi['reissueToken']>>) => void = () => undefined;
      reissueToken.mockReturnValue(
        new Promise((resolve) => {
          resolveReissue = resolve;
        }),
      );
      const { unmount } = renderComponent();
      await saveTheCard();
      await waitFor(() => expect(reissueToken).toHaveBeenCalled());

      unmount();
      resolveReissue({ ok: true, value: REISSUED });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(tokenStore.set).toHaveBeenLastCalledWith('n.e.w', '2026-11-29T00:00:00.000Z');
    });
  });

  describe('when the card is declined', () => {
    beforeEach(() => {
      saveCard.mockResolvedValue({ ok: false, message: 'Your card was declined.' });
    });

    it('shows the message and offers a retry', async () => {
      renderComponent();
      await submitEmail();

      await userEvent.click(await screen.findByRole('button', { name: 'Save card' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Your card was declined.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('retry requests a fresh setup intent', async () => {
      renderComponent();
      await submitEmail();
      await userEvent.click(await screen.findByRole('button', { name: 'Save card' }));

      await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(createSetupIntent).toHaveBeenCalledTimes(2));
      expect(card.destroy).toHaveBeenCalled();
    });
  });

  describe('when the API fails', () => {
    beforeEach(() => {
      createSetupIntent.mockResolvedValue({ ok: false, status: 400, code: 'email_invalid' });
    });

    it('shows the mapped message and offers a retry', async () => {
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save card' })).not.toBeInTheDocument();
    });
  });

  describe('when the API throttles', () => {
    it('shows the throttle message', async () => {
      createSetupIntent.mockResolvedValue({ ok: false, status: 429, code: 'throttler_exception' });
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('when the email is already registered on another device', () => {
    beforeEach(() => {
      createSetupIntent.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });
    });

    it('shows a terminal message with no retry', async () => {
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('already has a saved card on another device');
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save card' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Email')).toBeEnabled();
    });

    it('lets the guest start over with a different email', async () => {
      renderComponent();
      await submitEmail();
      await screen.findByRole('alert');

      await userEvent.clear(screen.getByLabelText('Email'));
      await userEvent.type(screen.getByLabelText('Email'), 'other@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

      await waitFor(() => expect(createSetupIntent).toHaveBeenLastCalledWith('other@example.com', null));
      expect(createSetupIntent).toHaveBeenCalledTimes(2);
    });

    describe('and the guest asks for a sign-in link', () => {
      async function openTokenRequired(): Promise<void> {
        renderComponent();
        await submitEmail();
        await screen.findByRole('alert');
      }

      function linkButton(): HTMLElement {
        return screen.getByRole('button', { name: 'Email me a sign-in link' });
      }

      it('requests a link for the typed email without creating a setup intent', async () => {
        await openTokenRequired();

        await userEvent.click(linkButton());

        await waitFor(() => expect(requestRecovery).toHaveBeenCalledWith('guest@example.com'));
        expect(createSetupIntent).toHaveBeenCalledTimes(1);
      });

      it('shows the fixed confirmation copy', async () => {
        await openTokenRequired();

        await userEvent.click(linkButton());

        expect(await screen.findByRole('status')).toHaveTextContent(
          'If this email has a saved card, a sign-in link is on its way. It expires in 15 minutes.',
        );
        expect(screen.queryByRole('button', { name: 'Email me a sign-in link' })).not.toBeInTheDocument();
      });

      it('lets the guest start over with a different email', async () => {
        await openTokenRequired();
        await userEvent.click(linkButton());

        await userEvent.click(await screen.findByRole('button', { name: 'Use a different email' }));

        expect(screen.getByLabelText('Email')).toBeEnabled();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      });

      describe('while the request is pending', () => {
        beforeEach(() => {
          requestRecovery.mockReturnValue(new Promise(() => {}));
        });

        it('locks the email input and Continue', async () => {
          await openTokenRequired();

          await userEvent.click(linkButton());

          expect(screen.getByLabelText('Email')).toBeDisabled();
          expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
        });

        it('disables the button and sends one request', async () => {
          await openTokenRequired();

          await userEvent.click(linkButton());
          await userEvent.click(screen.getByRole('button', { name: 'Sending…' }));

          expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
          expect(requestRecovery).toHaveBeenCalledTimes(1);
        });
      });

      describe('when the API throttles', () => {
        beforeEach(() => {
          requestRecovery.mockResolvedValue({ ok: false, status: 429, code: 'throttler_exception' });
        });

        it('shows the throttle message and keeps the button', async () => {
          await openTokenRequired();

          await userEvent.click(linkButton());

          await waitFor(() =>
            expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Wait a minute and try again.'),
          );
          expect(linkButton()).toBeEnabled();
        });
      });

      describe('when the request fails', () => {
        beforeEach(() => {
          requestRecovery.mockResolvedValue({ ok: false, status: 0, code: 'request_failed' });
        });

        it('shows the connection message and allows retry', async () => {
          await openTokenRequired();

          await userEvent.click(linkButton());

          await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('We could not reach the server'));
          expect(linkButton()).toBeEnabled();
        });
      });
    });
  });

  describe('when no publishable key is configured', () => {
    beforeEach(() => {
      stripeLoader.mockResolvedValue(null);
    });

    it('shows a configuration message and never calls the API', async () => {
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('Card payments are not configured.');
      expect(createSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when Stripe.js fails to load', () => {
    it('shows a retryable error', async () => {
      stripeLoader.mockRejectedValue(new Error('stripe_load_failed'));
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  describe('when the component unmounts while the setup request is pending', () => {
    it('creates no card element and stores no token', async () => {
      let resolveSetup: (value: Awaited<ReturnType<BidderApi['createSetupIntent']>>) => void = () => undefined;
      createSetupIntent.mockReturnValue(
        new Promise((resolve) => {
          resolveSetup = resolve;
        }),
      );
      const createCardElement = vi.fn(() => card);
      stripeLoader.mockResolvedValue({ createCardElement, saveCard });
      const { unmount } = renderComponent();
      await submitEmail();
      await waitFor(() => expect(createSetupIntent).toHaveBeenCalled());

      unmount();
      resolveSetup({ ok: true, value: SETUP });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(createCardElement).not.toHaveBeenCalled();
      expect(tokenStore.set).not.toHaveBeenCalled();
    });
  });

  describe('when the component unmounts while the card is mounted', () => {
    it('destroys the card element', async () => {
      const { unmount } = renderComponent();
      await submitEmail();
      await screen.findByRole('button', { name: 'Save card' });

      unmount();

      expect(card.destroy).toHaveBeenCalled();
    });
  });

  describe('when creating the card element throws', () => {
    it('shows a retryable error', async () => {
      stripeLoader.mockResolvedValue({
        createCardElement: () => {
          throw new Error('element_failed');
        },
        saveCard,
      });
      renderComponent();

      await submitEmail();

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  describe('when saving the card rejects', () => {
    it('shows a retryable error', async () => {
      saveCard.mockRejectedValue(new Error('network'));
      renderComponent();
      await submitEmail();

      await userEvent.click(await screen.findByRole('button', { name: 'Save card' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });
});

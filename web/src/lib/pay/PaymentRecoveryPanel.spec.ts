import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { ApiResult } from '../results/api-result.ts';
import type { PaymentRecoveryApi, RecoverySession } from './payment-recovery-api.ts';
import PaymentRecoveryPanel from './PaymentRecoveryPanel.svelte';
import type { PaymentConfirmResult, PaymentConfirmer } from './stripe-confirm.ts';

const TOKEN = 'secret.jwt.token';
const CLIENT_SECRET = 'pi_1_secret_abc';
const NOW = '2026-12-30T12:00:00.000Z';
const HOUR_MS = 3_600_000;

function sessionFixture(overrides: Partial<RecoverySession> = {}): RecoverySession {
  return {
    amountCents: 125_000,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox Paris',
    deadlineAt: new Date(Date.parse(NOW) + 23 * HOUR_MS).toISOString(),
    clientSecret: CLIENT_SECRET,
    paymentMethodId: 'pm_1',
    ...overrides,
  };
}

function failure(status: number, code: string): ApiResult<RecoverySession> {
  return { ok: false, status, code };
}

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('PaymentRecoveryPanel', () => {
  const openSession = vi.fn<PaymentRecoveryApi['openSession']>();
  const confirm = vi.fn<PaymentConfirmer['confirm']>();
  const loader = vi.fn<() => Promise<PaymentConfirmer | null>>();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

  async function renderPanel(): Promise<void> {
    render(PaymentRecoveryPanel, {
      token: TOKEN,
      api: { openSession },
      confirmLoader: loader,
      timeZone: 'Europe/Paris',
    });
    await flush();
  }

  function heading(): HTMLElement {
    return screen.getByRole('heading', { level: 1 });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    openSession.mockReset().mockResolvedValue({ ok: true, value: sessionFixture() });
    confirm.mockReset().mockResolvedValue({ ok: true, status: 'succeeded' });
    loader.mockReset().mockResolvedValue({ confirm });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('while the session is opening', () => {
    it('shows the loading state', () => {
      openSession.mockReturnValue(new Promise(() => undefined));
      render(PaymentRecoveryPanel, { token: TOKEN, api: { openSession }, confirmLoader: loader });

      expect(heading()).toHaveTextContent('Opening your payment');
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });

  describe('when the session opens', () => {
    beforeEach(renderPanel);

    it('opens the session once with the token', () => {
      expect(openSession).toHaveBeenCalledTimes(1);
      expect(openSession).toHaveBeenCalledWith(TOKEN);
    });

    it('shows race, spot, amount and deadline', () => {
      expect(heading()).toHaveTextContent('Confirm your payment');
      expect(screen.getByText('Hyrox Paris')).toBeInTheDocument();
      expect(screen.getByText('Left pec')).toBeInTheDocument();
      expect(screen.getByText('$1,250')).toBeInTheDocument();
      expect(screen.getByText('Dec 31, 2026, 12:00 PM GMT+1')).toBeInTheDocument();
    });

    it('counts down to the deadline', () => {
      expect(screen.getByText('Time left to confirm')).toBeInTheDocument();
      expect(screen.getByText('23h 00m')).toBeInTheDocument();
    });

    it('offers a confirm button naming the amount', () => {
      expect(screen.getByRole('button', { name: 'Confirm payment $1,250' })).toBeEnabled();
    });
  });

  describe('when the zone is unknown', () => {
    it('shows the raw value', async () => {
      openSession.mockResolvedValue({ ok: true, value: sessionFixture({ zone: 'NEW_ZONE' }) });

      await renderPanel();

      expect(screen.getByText('NEW_ZONE')).toBeInTheDocument();
    });
  });

  describe('when Stripe is not configured', () => {
    it('explains and offers no button', async () => {
      loader.mockResolvedValue(null);

      await renderPanel();

      expect(heading()).toHaveTextContent('Card payments are not available');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });

  describe('when Stripe.js fails to load', () => {
    beforeEach(async () => {
      loader.mockRejectedValueOnce(new Error('stripe_load_failed'));
      await renderPanel();
    });

    it('offers a retry', () => {
      expect(heading()).toHaveTextContent('We could not load this page');
    });

    it('recovers after Try again', async () => {
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      await flush();

      expect(heading()).toHaveTextContent('Confirm your payment');
    });
  });

  describe('when the backend refuses the session', () => {
    it.each([
      [401, 'recovery_token_invalid', 'This link does not work', null],
      [400, 'validation_failed', 'This link does not work', null],
      [410, 'recovery_closed', 'This payment link is closed', null],
      [409, 'payment_not_confirmable', 'Payment in progress', 'Check again'],
      [429, 'request_failed', 'Too many attempts', 'Try again'],
      [502, 'stripe_unavailable', 'We could not load this page', 'Try again'],
      [502, 'request_failed', 'We could not load this page', 'Try again'],
    ])('maps %i %s to the right state', async (status, code, title, action) => {
      openSession.mockResolvedValue(failure(status, code));

      await renderPanel();

      expect(heading()).toHaveTextContent(title);

      if (action == null) {
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
      } else {
        expect(screen.getByRole('button', { name: action })).toBeInTheDocument();
      }
    });

    it('links the closed state back to the auctions', async () => {
      openSession.mockResolvedValue(failure(410, 'recovery_closed'));

      await renderPanel();

      expect(screen.getByRole('link', { name: 'Browse auctions' })).toHaveAttribute('href', '/auctions');
    });

    it.each([
      [409, 'payment_not_confirmable', 'Check again'],
      [429, 'request_failed', 'Try again'],
    ])('opens the session again from %i', async (status, code, action) => {
      openSession.mockResolvedValueOnce(failure(status, code));
      await renderPanel();

      await user.click(screen.getByRole('button', { name: action }));
      await flush();

      expect(openSession).toHaveBeenCalledTimes(2);
      expect(heading()).toHaveTextContent('Confirm your payment');
    });
  });

  describe('when the bidder confirms', () => {
    beforeEach(renderPanel);

    describe('while Stripe is working', () => {
      beforeEach(async () => {
        confirm.mockReturnValue(new Promise(() => undefined));
        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
      });

      it('marks the button busy and aria-disabled without dropping focus', () => {
        const button = screen.getByRole('button', { name: 'Confirming with your bank...' });

        expect(button).not.toBeDisabled();
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).toHaveAttribute('aria-busy', 'true');
        expect(button).toHaveFocus();
      });
    });

    describe('when the button is clicked twice', () => {
      it('confirms once with the secret and payment method', async () => {
        const button = screen.getByRole('button', { name: 'Confirm payment $1,250' });

        await user.dblClick(button);
        await flush();

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(confirm).toHaveBeenCalledWith(CLIENT_SECRET, 'pm_1');
      });
    });

    describe('when the payment succeeds', () => {
      it('shows the submitted state', async () => {
        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush();

        expect(heading()).toHaveTextContent('Payment submitted');
        expect(screen.getByText(/confirmation email follows/)).toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
      });

      it('moves focus to the new heading', async () => {
        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush();

        expect(heading()).toHaveFocus();
      });
    });

    describe('when the payment is still processing', () => {
      it('shows the submitted state', async () => {
        confirm.mockResolvedValue({ ok: true, status: 'processing' });

        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush();

        expect(heading()).toHaveTextContent('Payment submitted');
      });
    });
  });

  describe('when the payment does not complete', () => {
    beforeEach(renderPanel);

    it.each([
      ['declined', 'Your bank declined this payment.'],
      ['authentication_failed', 'Your bank could not verify this payment.'],
      ['unavailable', 'We could not reach our payment provider.'],
    ] as const)('explains a %s result and allows another try', async (kind, copy) => {
      confirm.mockResolvedValueOnce({ ok: false, kind } satisfies PaymentConfirmResult);

      await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
      await flush();

      expect(heading()).toHaveTextContent('Payment not completed');
      expect(screen.getByRole('alert')).toHaveTextContent(copy);
      expect(screen.getByRole('alert')).toHaveTextContent('You can try again until');

      await user.click(screen.getByRole('button', { name: 'Try again' }));
      await flush();

      expect(confirm).toHaveBeenCalledTimes(2);
      expect(heading()).toHaveTextContent('Payment submitted');
    });

    describe('when the intent is no longer open', () => {
      it('shows the closed state', async () => {
        confirm.mockResolvedValue({ ok: false, kind: 'closed' });

        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush();

        expect(heading()).toHaveTextContent('This payment link is closed');
      });
    });
  });

  describe('when the deadline passes', () => {
    const SOON_MS = 5000;

    function soon(): RecoverySession {
      return sessionFixture({ deadlineAt: new Date(Date.parse(NOW) + SOON_MS).toISOString() });
    }

    describe('while the bidder has not confirmed', () => {
      beforeEach(async () => {
        openSession.mockResolvedValue({ ok: true, value: soon() });
        await renderPanel();
        await flush(SOON_MS + 1000);
      });

      it('shows the expired state without a confirm button', () => {
        expect(heading()).toHaveTextContent('Time to confirm has passed');
        expect(screen.queryByRole('button', { name: /Confirm payment/ })).not.toBeInTheDocument();
      });

      describe('when checking again and the backend says closed', () => {
        it('stays expired', async () => {
          openSession.mockResolvedValueOnce(failure(410, 'recovery_closed'));

          await user.click(screen.getByRole('button', { name: 'Check again' }));
          await flush();

          expect(heading()).toHaveTextContent('This payment link is closed');
        });
      });

      describe('when checking again and the deadline is later', () => {
        it('returns to ready', async () => {
          openSession.mockResolvedValueOnce({ ok: true, value: sessionFixture() });

          await user.click(screen.getByRole('button', { name: 'Check again' }));
          await flush();

          expect(heading()).toHaveTextContent('Confirm your payment');
        });
      });
    });

    describe('while the bank is confirming', () => {
      it('does not interrupt', async () => {
        openSession.mockResolvedValue({ ok: true, value: soon() });
        confirm.mockReturnValue(new Promise(() => undefined));
        await renderPanel();

        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush(SOON_MS + 1000);

        expect(screen.getByRole('button', { name: 'Confirming with your bank...' })).toHaveAttribute(
          'aria-disabled',
          'true',
        );
      });
    });

    describe('when the deadline passed before the expiry check ran', () => {
      it('goes to expired without calling Stripe', async () => {
        openSession.mockResolvedValue({ ok: true, value: soon() });
        await renderPanel();
        vi.setSystemTime(Date.parse(NOW) + SOON_MS + 1);

        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));

        expect(confirm).not.toHaveBeenCalled();
        expect(heading()).toHaveTextContent('Time to confirm has passed');
      });
    });

    describe('when a failure arrives after the deadline', () => {
      it('goes straight to expired', async () => {
        openSession.mockResolvedValue({ ok: true, value: soon() });
        confirm.mockImplementation(() => {
          vi.setSystemTime(Date.parse(NOW) + SOON_MS + 1);

          return Promise.resolve({ ok: false, kind: 'declined' });
        });
        await renderPanel();

        await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
        await flush();

        expect(heading()).toHaveTextContent('Time to confirm has passed');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
    });
  });

  describe('when handling the token and client secret', () => {
    it('never logs or renders them', async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      );
      await renderPanel();
      await user.click(screen.getByRole('button', { name: 'Confirm payment $1,250' }));
      await flush();

      const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));

      expect(logged).not.toContain(TOKEN);
      expect(logged).not.toContain(CLIENT_SECRET);
      expect(document.body.innerHTML).not.toContain(TOKEN);
      expect(document.body.innerHTML).not.toContain(CLIENT_SECRET);
      vi.restoreAllMocks();
    });
  });
});

import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { BidderApi } from '../bidder/bidder-api.ts';
import RecoveryRequestForm from './RecoveryRequestForm.svelte';

describe('RecoveryRequestForm', () => {
  let requestRecovery: Mock<BidderApi['requestRecovery']>;

  beforeEach(() => {
    requestRecovery = vi.fn<BidderApi['requestRecovery']>().mockResolvedValue({
      ok: true,
      value: { status: 'recovery_pending' },
    });
    render(RecoveryRequestForm, { props: { api: { requestRecovery } } });
  });

  describe('when the email is invalid', () => {
    beforeEach(async () => {
      await userEvent.type(screen.getByLabelText('Email you bid with'), 'nope');
      await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    });

    it('shows a validation message and does not call the api', () => {
      expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
      expect(screen.getByLabelText('Email you bid with')).toHaveAttribute('aria-invalid', 'true');
      expect(requestRecovery).not.toHaveBeenCalled();
    });
  });

  describe('when the request succeeds', () => {
    beforeEach(async () => {
      await userEvent.type(screen.getByLabelText('Email you bid with'), ' sam@example.com ');
      await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    });

    it('sends the trimmed email once', () => {
      expect(requestRecovery).toHaveBeenCalledExactlyOnceWith('sam@example.com');
    });

    it('shows the generic confirmation', async () => {
      expect(await screen.findByText(/sign-in link is on its way/)).toBeInTheDocument();
    });
  });

  describe('when throttled', () => {
    it('shows the wait message', async () => {
      requestRecovery.mockResolvedValue({ ok: false, status: 429, code: 'ThrottlerException' });
      await userEvent.type(screen.getByLabelText('Email you bid with'), 'sam@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

      expect(await screen.findByText('Too many attempts. Wait a minute and try again.')).toBeInTheDocument();
    });
  });

  describe('while the request is pending', () => {
    it('disables the button and guards double submit', async () => {
      let resolve: (value: Awaited<ReturnType<BidderApi['requestRecovery']>>) => void = () => undefined;

      requestRecovery.mockReturnValue(new Promise((done) => (resolve = done)));
      await userEvent.type(screen.getByLabelText('Email you bid with'), 'sam@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

      expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();

      resolve({ ok: true, value: { status: 'recovery_pending' } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled());

      expect(requestRecovery).toHaveBeenCalledTimes(1);
    });
  });
});

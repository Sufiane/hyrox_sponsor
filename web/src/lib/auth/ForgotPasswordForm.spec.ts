import type { Mock } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ForgotPasswordForm from './ForgotPasswordForm.svelte';

describe('ForgotPasswordForm', () => {
  let request: Mock<(email: string) => Promise<unknown>>;
  let messageFor: Mock<(error: unknown) => string>;

  beforeEach(() => {
    request = vi.fn<(email: string) => Promise<unknown>>().mockResolvedValue({ status: 'password_reset_requested' });
    messageFor = vi.fn<(error: unknown) => string>().mockReturnValue('Too many attempts.');
    render(ForgotPasswordForm, { request, messageFor, loginHref: '/login' });
  });

  async function submit(email: string): Promise<void> {
    const user = userEvent.setup();

    if (email !== '') {
      await user.type(screen.getByLabelText('Email'), email);
    }

    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
  }

  it('links back to sign in', () => {
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  describe('when the email is invalid', () => {
    it('shows a field error and does not call request', async () => {
      await submit('nope');

      expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
      expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
      expect(request).not.toHaveBeenCalled();
    });
  });

  describe('when the email is valid', () => {
    it('requests with the trimmed email and shows the generic message', async () => {
      await submit(' a@b.co ');

      expect(request).toHaveBeenCalledWith('a@b.co');
      expect(await screen.findByRole('status')).toHaveTextContent(
        'If an account exists for that email, we sent a reset link.',
      );
      expect(screen.queryByLabelText('Email')).toBeNull();
      expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    });
  });

  describe('when the request fails', () => {
    it('shows the mapped message and keeps the form', async () => {
      request.mockRejectedValue(new Error('boom'));

      await submit('a@b.co');

      expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts.');
      expect(messageFor).toHaveBeenCalledWith(expect.any(Error));
      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('when the request is pending', () => {
    it('disables the button and shows Sending...', async () => {
      request.mockReturnValue(new Promise(() => {}));

      await submit('a@b.co');

      const button = await screen.findByRole('button', { name: 'Sending...' });

      expect(button).toBeDisabled();
    });
  });

  describe('when the reset link was sent', () => {
    it('offers a send again button with a cooldown', async () => {
      await submit('a@b.co');

      expect(await screen.findByText("Didn't get it? Check spam or try again.")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Send again in 60s/ })).toBeDisabled();
      expect(request).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the cooldown has elapsed', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('requests again on send again', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await submit('a@b.co');
      await screen.findByText("Didn't get it? Check spam or try again.");

      vi.advanceTimersByTime(60_000);
      await user.click(await screen.findByRole('button', { name: 'Send again' }));

      expect(request).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenLastCalledWith('a@b.co');
    });
  });
});

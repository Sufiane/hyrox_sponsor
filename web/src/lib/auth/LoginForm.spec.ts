import type { Mock } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { AuthApiError } from './auth-types.ts';
import LoginForm from './LoginForm.svelte';
import { createFakeSession } from './test-session.ts';
import type { FakeSession } from './test-session.ts';

describe('LoginForm', () => {
  let session: FakeSession;
  let onsuccess: Mock<() => void>;

  beforeEach(() => {
    session = createFakeSession();
    onsuccess = vi.fn<() => void>();
    render(LoginForm, { session, onsuccess });
  });

  async function fillAndSubmit(email: string, password: string): Promise<void> {
    const user = userEvent.setup();

    if (email !== '') {
      await user.type(screen.getByLabelText('Email'), email);
    }

    if (password !== '') {
      await user.type(screen.getByLabelText('Password'), password);
    }

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
  }

  describe('when rendered', () => {
    it('links to the forgot password page', () => {
      expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password');
    });
  });

  describe('when the credentials are accepted', () => {
    it('logs in with the trimmed email and calls onsuccess', async () => {
      await fillAndSubmit(' a@b.co ', 'secret');

      expect(session.login).toHaveBeenCalledWith('a@b.co', 'secret');
      expect(onsuccess).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the credentials are rejected', () => {
    it('shows the incorrect-credentials message', async () => {
      session.login.mockRejectedValue(new AuthApiError(401, 'invalid_credentials'));

      await fillAndSubmit('a@b.co', 'bad');

      expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
      expect(onsuccess).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Resend verification email' })).toBeNull();
    });
  });

  describe('when the email is not verified', () => {
    it('shows the message and a resend button', async () => {
      session.login.mockRejectedValue(new AuthApiError(403, 'email_not_verified'));

      await fillAndSubmit('a@b.co', 'secret');

      expect(await screen.findByRole('alert')).toHaveTextContent('Please verify your email before signing in.');
      expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeInTheDocument();
      expect(onsuccess).not.toHaveBeenCalled();
    });

    it('resends the verification email to the entered address', async () => {
      const user = userEvent.setup();
      session.login.mockRejectedValue(new AuthApiError(403, 'email_not_verified'));

      await fillAndSubmit('a@b.co', 'secret');
      await screen.findByRole('button', { name: 'Resend verification email' });

      await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

      expect(session.resendVerification).toHaveBeenCalledWith('a@b.co');
      expect(await screen.findByText('Verification email sent. Check your inbox.')).toBeInTheDocument();
    });

    it('shows the error when resending fails', async () => {
      const user = userEvent.setup();
      session.login.mockRejectedValue(new AuthApiError(403, 'email_not_verified'));
      session.resendVerification.mockRejectedValue(new AuthApiError(429, 'rate_limited'));

      await fillAndSubmit('a@b.co', 'secret');
      await screen.findByRole('button', { name: 'Resend verification email' });

      await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('when the email is empty', () => {
    it('blocks submit and shows a field error', async () => {
      await fillAndSubmit('', 'secret');

      expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
      expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
      expect(session.login).not.toHaveBeenCalled();
    });
  });

  describe('while the request is pending', () => {
    it('disables the submit button', async () => {
      session.login.mockReturnValue(new Promise(() => undefined));

      await fillAndSubmit('a@b.co', 'secret');

      expect(await screen.findByRole('button', { name: 'Signing in...' })).toBeDisabled();
    });
  });

  describe('when the credentials are rejected with invalid_credentials', () => {
    it('offers a password reset link', async () => {
      session.login.mockRejectedValue(new AuthApiError(401, 'invalid_credentials'));

      await fillAndSubmit('a@b.co', 'bad');

      expect(await screen.findByText(/Forgot your password\?/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Reset it' })).toHaveAttribute('href', '/forgot-password');
    });
  });

  describe('when the server rate limits the login', () => {
    it('shows the lockout message with a reset link', async () => {
      session.login.mockRejectedValue(new AuthApiError(429, 'rate_limited'));

      await fillAndSubmit('a@b.co', 'bad');

      expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Reset your password instead' })).toHaveAttribute(
        'href',
        '/forgot-password',
      );
      expect(screen.queryByText(/Forgot your password\?/)).toBeNull();
    });
  });

  describe('when the verification email was resent', () => {
    it('disables resend during the cooldown', async () => {
      const user = userEvent.setup();
      session.login.mockRejectedValue(new AuthApiError(403, 'email_not_verified'));

      await fillAndSubmit('a@b.co', 'secret');
      await user.click(await screen.findByRole('button', { name: 'Resend verification email' }));

      expect(await screen.findByRole('button', { name: /Resend in 60s/ })).toBeDisabled();
    });
  });

  describe('when the password toggle is used', () => {
    it('reveals the password', async () => {
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Show password' }));

      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    });
  });
});

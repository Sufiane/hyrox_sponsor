import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { AuthApiError } from './auth-types.ts';
import VerifyEmailPanel from './VerifyEmailPanel.svelte';
import { createFakeSession } from './test-session.ts';
import type { FakeSession } from './test-session.ts';

describe('VerifyEmailPanel', () => {
  let session: FakeSession;
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    session = createFakeSession();
    user = userEvent.setup();
  });

  describe('when a token is present', () => {
    describe('and verification succeeds', () => {
      it('shows the verified state with a sign in link', async () => {
        render(VerifyEmailPanel, { session, token: 'raw-token' });

        expect(await screen.findByText('Your email is verified.')).toBeInTheDocument();
        expect(session.verifyEmail).toHaveBeenCalledWith('raw-token');
        expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
      });
    });

    describe('and the token is invalid', () => {
      it('shows the invalid message with a resend form', async () => {
        session.verifyEmail.mockRejectedValue(new AuthApiError(400, 'verification_token_invalid'));
        render(VerifyEmailPanel, { session, token: 'stale-token' });

        expect(await screen.findByText('This verification link is invalid or has expired.')).toBeInTheDocument();
        expect(screen.getByLabelText('Email')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeInTheDocument();
      });
    });
  });

  describe('when no token is present', () => {
    it('shows the resend form without verifying', () => {
      render(VerifyEmailPanel, { session, token: null });

      expect(session.verifyEmail).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeInTheDocument();
    });

    it('resends to the entered address', async () => {
      render(VerifyEmailPanel, { session, token: null });

      await user.type(screen.getByLabelText('Email'), ' ada@example.com ');
      await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

      expect(session.resendVerification).toHaveBeenCalledWith('ada@example.com');
      expect(await screen.findByText('Verification email sent. Check your inbox.')).toBeInTheDocument();
    });

    it('shows the error when resending fails', async () => {
      session.resendVerification.mockRejectedValue(new AuthApiError(429, 'rate_limited'));
      render(VerifyEmailPanel, { session, token: null });

      await user.type(screen.getByLabelText('Email'), 'ada@example.com');
      await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('when the token is invalid', () => {
    beforeEach(async () => {
      session.verifyEmail.mockRejectedValue(new AuthApiError(400, 'verification_token_invalid'));
      render(VerifyEmailPanel, { session, token: 'stale-token' });
      await screen.findByText('This verification link is invalid or has expired.');
    });

    it('explains the link may have been used and offers sign in', () => {
      expect(screen.getByText(/already have been used/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    });
  });

  describe('when no token is present', () => {
    it('shows the enter-your-email hint and navigation links', () => {
      render(VerifyEmailPanel, { session, token: null });

      expect(screen.getByText('Enter your email and we will send a new link.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Use a different email' })).toHaveAttribute('href', '/signup');
      expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    });
  });

  describe('when the verification email was resent', () => {
    it('disables resend during the cooldown', async () => {
      render(VerifyEmailPanel, { session, token: null });

      await user.type(screen.getByLabelText('Email'), 'ada@example.com');
      await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

      expect(await screen.findByRole('button', { name: /Resend in 60s/ })).toBeDisabled();
    });
  });
});

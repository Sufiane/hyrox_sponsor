import type { Mock } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ResetPasswordForm from './ResetPasswordForm.svelte';

const PASSWORD = 'long-enough-1';

describe('ResetPasswordForm', () => {
  let confirm: Mock<(token: string, password: string) => Promise<void>>;
  let messageFor: Mock<(error: unknown) => string>;
  let isInvalidToken: Mock<(error: unknown) => boolean>;

  beforeEach(() => {
    confirm = vi.fn<(token: string, password: string) => Promise<void>>().mockResolvedValue(undefined);
    messageFor = vi.fn<(error: unknown) => string>().mockReturnValue('Something went wrong. Try again.');
    isInvalidToken = vi.fn<(error: unknown) => boolean>().mockReturnValue(false);
  });

  function renderForm(token: string | null): void {
    render(ResetPasswordForm, {
      token,
      confirm,
      messageFor,
      isInvalidToken,
      loginHref: '/login',
      forgotHref: '/forgot-password',
    });
  }

  async function submit(password: string, confirmPassword: string): Promise<void> {
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('New password'), password);
    await user.type(screen.getByLabelText('Confirm new password'), confirmPassword);
    await user.click(screen.getByRole('button', { name: 'Update password' }));
  }

  describe('when there is no token', () => {
    beforeEach(() => renderForm(null));

    it('shows the invalid banner with a link to request a new one', () => {
      expect(screen.getByRole('alert')).toHaveTextContent('This reset link is invalid or has expired.');
      expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password');
    });

    it('renders no inputs', () => {
      expect(screen.queryByLabelText('New password')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Update password' })).toBeNull();
    });
  });

  describe('when there is a token', () => {
    beforeEach(() => renderForm('raw-token'));

    it('shows the length hint', () => {
      expect(screen.getByText('10 to 128 characters.')).toBeInTheDocument();
    });

    describe('when the passwords differ', () => {
      it('shows a mismatch error and does not confirm', async () => {
        await submit(PASSWORD, 'different-pass-1');

        expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
        expect(confirm).not.toHaveBeenCalled();
      });
    });

    describe('when the password is too short', () => {
      it('shows a length error and does not confirm', async () => {
        await submit('short', 'short');

        expect(await screen.findByText('Password must be at least 10 characters.')).toBeInTheDocument();
        expect(confirm).not.toHaveBeenCalled();
      });
    });

    describe('when the reset succeeds', () => {
      it('confirms with token and password, then shows success with a login link', async () => {
        await submit(PASSWORD, PASSWORD);

        expect(confirm).toHaveBeenCalledWith('raw-token', PASSWORD);
        expect(await screen.findByRole('status')).toHaveTextContent(
          'Password updated. Sign in with your new password.',
        );
        expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
        expect(screen.queryByLabelText('New password')).toBeNull();
      });
    });

    describe('when the token is rejected', () => {
      it('shows the invalid banner with the forgot link', async () => {
        const error = new Error('invalid');

        confirm.mockRejectedValue(error);
        isInvalidToken.mockImplementation((value) => value === error);

        await submit(PASSWORD, PASSWORD);

        expect(await screen.findByRole('alert')).toHaveTextContent('This reset link is invalid or has expired.');
        expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password');
        expect(screen.queryByLabelText('New password')).toBeNull();
      });
    });

    describe('when another error occurs', () => {
      it('shows the mapped message and keeps the form', async () => {
        confirm.mockRejectedValue(new Error('boom'));

        await submit(PASSWORD, PASSWORD);

        expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
        expect(screen.getByLabelText('New password')).toBeInTheDocument();
      });
    });

    describe('when the request is pending', () => {
      it('disables the button and shows Updating...', async () => {
        confirm.mockReturnValue(new Promise(() => {}));

        await submit(PASSWORD, PASSWORD);

        expect(await screen.findByRole('button', { name: 'Updating...' })).toBeDisabled();
      });
    });
  });
});

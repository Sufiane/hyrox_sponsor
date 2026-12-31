import type { Mock } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { StaffApiError } from './staff-auth-types.ts';
import StaffLoginForm from './StaffLoginForm.svelte';
import { createFakeStaffSession } from './test-staff-session.ts';
import type { FakeStaffSession } from './test-staff-session.ts';

describe('StaffLoginForm', () => {
  let session: FakeStaffSession;
  let onsuccess: Mock<() => void>;

  beforeEach(() => {
    session = createFakeStaffSession();
    onsuccess = vi.fn<() => void>();
    render(StaffLoginForm, { session, onsuccess });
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
    it('links to the staff forgot password page', () => {
      expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/staff/forgot-password');
    });
  });

  describe('when the credentials are accepted', () => {
    it('logs in with the trimmed email and calls onsuccess', async () => {
      await fillAndSubmit(' s@b.co ', 'secret');

      expect(session.login).toHaveBeenCalledWith('s@b.co', 'secret');
      expect(onsuccess).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the credentials are rejected', () => {
    it('shows the incorrect-credentials message', async () => {
      session.login.mockRejectedValue(new StaffApiError(401, 'invalid_credentials'));

      await fillAndSubmit('s@b.co', 'bad');

      expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
      expect(onsuccess).not.toHaveBeenCalled();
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

      await fillAndSubmit('s@b.co', 'secret');

      expect(await screen.findByRole('button', { name: 'Signing in...' })).toBeDisabled();
    });
  });
});

import { render, screen } from '@testing-library/svelte';
import StaffResetPasswordPage from './+page.svelte';

const { page } = vi.hoisted(() => ({
  page: { url: new URL('http://localhost/staff/reset-password') },
}));

vi.mock('$app/state', () => ({ page }));

describe('staff reset password page', () => {
  let replaceState: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    replaceState = vi.spyOn(history, 'replaceState');
  });

  afterEach(() => {
    replaceState.mockRestore();
  });

  describe('when the url carries a token', () => {
    beforeEach(() => {
      page.url = new URL('http://localhost/staff/reset-password?token=abc');
      render(StaffResetPasswordPage);
    });

    it('renders the form', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Reset password' })).toBeInTheDocument();
      expect(screen.getByLabelText('New password')).toHaveAttribute('id', 'staff-reset-password');
    });

    it('strips the token from the address bar', () => {
      expect(replaceState).toHaveBeenCalledTimes(1);
      expect(replaceState.mock.calls[0][2]).toBe('/staff/reset-password');
    });
  });

  describe('when the url has no token', () => {
    beforeEach(() => {
      page.url = new URL('http://localhost/staff/reset-password');
      render(StaffResetPasswordPage);
    });

    it('shows the invalid banner linking to staff forgot password', () => {
      expect(screen.getByRole('alert')).toHaveTextContent('This reset link is invalid or has expired.');
      expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
        'href',
        '/staff/forgot-password',
      );
    });

    it('does not touch history', () => {
      expect(replaceState).not.toHaveBeenCalled();
    });
  });
});

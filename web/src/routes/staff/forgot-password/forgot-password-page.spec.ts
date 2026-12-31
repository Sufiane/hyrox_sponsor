import { render, screen } from '@testing-library/svelte';
import StaffForgotPasswordPage from './+page.svelte';

describe('staff forgot password page', () => {
  beforeEach(() => {
    render(StaffForgotPasswordPage);
  });

  it('shows the staff header', () => {
    expect(screen.getByText('Staff')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeInTheDocument();
  });

  it('renders the form with a link back to staff sign in', () => {
    expect(screen.getByLabelText('Email')).toHaveAttribute('id', 'staff-forgot-email');
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/staff/login');
  });
});

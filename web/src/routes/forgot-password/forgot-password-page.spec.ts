import { render, screen } from '@testing-library/svelte';
import ForgotPasswordPage from './+page.svelte';

describe('forgot password page', () => {
  beforeEach(() => {
    render(ForgotPasswordPage);
  });

  it('shows the header', () => {
    expect(screen.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeInTheDocument();
  });

  it('renders the form with a link back to sign in', () => {
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  it('links to sign up', () => {
    expect(screen.getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '/signup');
  });
});

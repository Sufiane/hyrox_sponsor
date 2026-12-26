import { render, screen } from '@testing-library/svelte';
import ProfilePage from './+page.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/auth/session.svelte.ts', () => ({
  session: {
    status: 'authenticated',
    athlete: { id: 'a 1', name: 'Sam Kim', email: 'sam@example.com', isAdult: true, emailVerified: true },
  },
}));

vi.mock('../../../lib/trust/TrustScorePanel.svelte', async () => ({
  default: (await import('./profile-page-stub.svelte')).default,
}));

vi.mock('../../../lib/account-profile/CountryPanel.svelte', async () => ({
  default: (await import('./profile-page-country-stub.svelte')).default,
}));

describe('account profile page', () => {
  it('renders the country panel', () => {
    render(ProfilePage);

    expect(screen.getByText('country panel')).toBeInTheDocument();
  });

  it('links to the public profile by athlete id', () => {
    render(ProfilePage);

    expect(screen.getByRole('link', { name: 'View public profile' })).toHaveAttribute('href', '/athletes/a%201');
  });
});

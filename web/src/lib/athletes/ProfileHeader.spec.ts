import { render, screen } from '@testing-library/svelte';
import ProfileHeader from './ProfileHeader.svelte';

describe('ProfileHeader', () => {
  beforeEach(() => {
    render(ProfileHeader, { displayName: 'Sam K.', score: 65, band: 'good' });
  });

  it('shows the display name as the heading', () => {
    expect(screen.getByRole('heading', { level: 1, name: 'Sam K.' })).toBeInTheDocument();
  });

  it('shows the trust score and band', () => {
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '65');
    expect(screen.getByText('Good standing')).toBeInTheDocument();
  });
});

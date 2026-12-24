import { render, screen } from '@testing-library/svelte';
import ProfileHeader from './ProfileHeader.svelte';

describe('ProfileHeader', () => {
  beforeEach(() => {
    render(ProfileHeader, { displayName: 'Sam K.' });
  });

  it('shows the display name as the heading', () => {
    expect(screen.getByRole('heading', { level: 1, name: 'Sam K.' })).toBeInTheDocument();
  });

  it('labels the hero as a Hyrox athlete profile', () => {
    expect(screen.getByText('Hyrox athlete')).toBeInTheDocument();
  });
});

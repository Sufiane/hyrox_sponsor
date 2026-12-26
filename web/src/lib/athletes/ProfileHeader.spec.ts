import { render, screen } from '@testing-library/svelte';
import ProfileHeader from './ProfileHeader.svelte';

describe('ProfileHeader', () => {
  describe('without a country', () => {
    beforeEach(() => {
      render(ProfileHeader, { displayName: 'Sam K.' });
    });

    it('shows the display name as the heading', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Sam K.' })).toBeInTheDocument();
    });

    it('labels the hero as a Hyrox athlete profile', () => {
      expect(screen.getByText('Hyrox athlete')).toBeInTheDocument();
    });

    it('shows no country', () => {
      expect(screen.queryByTitle('Spain')).toBeNull();
    });
  });

  describe('with a country', () => {
    it('shows the flag and code', () => {
      render(ProfileHeader, { displayName: 'Sam K.', country: 'ES' });

      expect(screen.getByTitle('Spain')).toHaveTextContent('ES');
    });
  });
});

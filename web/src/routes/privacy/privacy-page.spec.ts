import { render, screen } from '@testing-library/svelte';
import PrivacyPage from './+page.svelte';

describe('privacy page', () => {
  describe('when rendered', () => {
    beforeEach(() => {
      render(PrivacyPage);
    });

    it('shows the title as the main heading', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeInTheDocument();
    });

    it('says it is a draft placeholder', () => {
      expect(screen.getByRole('note')).toHaveTextContent(/DRAFT/);
    });

    it('links to the terms', () => {
      expect(screen.getByRole('link', { name: 'Read the Terms of Service' })).toHaveAttribute('href', '/terms');
    });
  });
});

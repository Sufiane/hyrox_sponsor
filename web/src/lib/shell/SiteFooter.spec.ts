import { render, screen } from '@testing-library/svelte';
import SiteFooter from './SiteFooter.svelte';

describe('SiteFooter', () => {
  describe('when rendered', () => {
    beforeEach(() => {
      render(SiteFooter);
    });

    it('is a contentinfo landmark', () => {
      expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    });

    it('links to the terms and privacy pages', () => {
      expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
      expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    });

    it('states it is not affiliated with HYROX', () => {
      expect(screen.getByText(/not affiliated with HYROX/)).toBeInTheDocument();
    });
  });
});

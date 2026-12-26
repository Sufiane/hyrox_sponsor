import { render, screen, within } from '@testing-library/svelte';
import Breadcrumbs from './Breadcrumbs.svelte';

describe('Breadcrumbs', () => {
  describe('when given a trail', () => {
    beforeEach(() => {
      render(Breadcrumbs, {
        items: [{ label: 'Races', href: '/results' }, { label: 'Hyrox Berlin' }],
      });
    });

    it('is a labelled breadcrumb navigation', () => {
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
    });

    it('links earlier items', () => {
      expect(screen.getByRole('link', { name: 'Races' })).toHaveAttribute('href', '/results');
    });

    it('marks the last item as the current page without a link', () => {
      const nav = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));

      expect(nav.getByText('Hyrox Berlin')).toHaveAttribute('aria-current', 'page');
      expect(nav.queryByRole('link', { name: 'Hyrox Berlin' })).toBeNull();
    });
  });

  describe('when the last item has an href', () => {
    it('still renders it as plain current text', () => {
      render(Breadcrumbs, {
        items: [
          { label: 'Athletes', href: '/athletes' },
          { label: 'Sam K.', href: '/x' },
        ],
      });

      expect(screen.queryByRole('link', { name: 'Sam K.' })).toBeNull();
      expect(screen.getByText('Sam K.')).toHaveAttribute('aria-current', 'page');
    });
  });
});

import { render, screen } from '@testing-library/svelte';
import PageHeader from './PageHeader.svelte';

describe('PageHeader', () => {
  describe('when given an eyebrow, title and subtitle', () => {
    beforeEach(() => {
      render(PageHeader, { eyebrow: 'Your account', title: 'Payouts', subtitle: 'Get paid.' });
    });

    it('renders the title as the one h1', () => {
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1, name: 'Payouts' })).toBeInTheDocument();
    });

    it('renders the eyebrow and subtitle', () => {
      expect(screen.getByText('Your account')).toBeInTheDocument();
      expect(screen.getByText('Get paid.')).toBeInTheDocument();
    });
  });

  describe('when there is no subtitle', () => {
    it('renders without one', () => {
      render(PageHeader, { eyebrow: 'Staff', title: 'Queue' });

      expect(screen.queryByText('Get paid.')).toBeNull();
    });
  });

  describe('when the hero variant is used', () => {
    it('uses the pitch hero styling', () => {
      render(PageHeader, { eyebrow: 'Hyrox Sponsor', title: 'Race results', variant: 'hero' });

      expect(screen.getByRole('heading', { level: 1 }).parentElement).toHaveClass('bg-pitch');
    });
  });
});

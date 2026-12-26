import { render, screen } from '@testing-library/svelte';
import PayoutCtaLink from './PayoutCtaLink.svelte';
import { PRIMARY_BUTTON_CLASS } from '../ui/ui-classes.ts';

describe('PayoutCtaLink', () => {
  describe('when rendered', () => {
    beforeEach(() => {
      render(PayoutCtaLink, { label: 'Set up payouts' });
    });

    it('links to the payouts page', () => {
      expect(screen.getByRole('link', { name: 'Set up payouts' })).toHaveAttribute('href', '/account/payouts');
    });

    it('uses the app-wide primary button styling', () => {
      const link = screen.getByRole('link', { name: 'Set up payouts' });

      for (const token of PRIMARY_BUTTON_CLASS.split(' ').filter((name) => !name.startsWith('disabled:'))) {
        expect(link).toHaveClass(token);
      }
    });
  });
});

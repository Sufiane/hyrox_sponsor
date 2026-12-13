import { render, screen } from '@testing-library/svelte';
import SponsorshipTotal from './SponsorshipTotal.svelte';

describe('SponsorshipTotal', () => {
  describe('when the total is zero', () => {
    it('shows the empty message', () => {
      render(SponsorshipTotal, { cents: 0 });

      expect(screen.getByText('No sponsorships yet')).toBeInTheDocument();
      expect(screen.queryByText('$0')).not.toBeInTheDocument();
    });
  });

  describe('when the total is under one dollar', () => {
    it('shows the empty message', () => {
      render(SponsorshipTotal, { cents: 99 });

      expect(screen.getByText('No sponsorships yet')).toBeInTheDocument();
      expect(screen.queryByText('$0')).not.toBeInTheDocument();
    });
  });

  describe('when the total is positive', () => {
    it('shows the formatted dollars as sponsored', () => {
      render(SponsorshipTotal, { cents: 1_250_000 });

      expect(screen.getByText('$12,500')).toBeInTheDocument();
      expect(screen.getByText('sponsored')).toBeInTheDocument();
    });
  });
});

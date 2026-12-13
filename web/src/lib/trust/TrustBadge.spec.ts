import { render, screen } from '@testing-library/svelte';
import TrustBadge from './TrustBadge.svelte';

describe('TrustBadge', () => {
  beforeEach(() => {
    render(TrustBadge, { score: 72, band: 'good' });
  });

  it('shows the score as text', () => {
    expect(screen.getByText('72')).toBeInTheDocument();
  });

  it('shows the band label as text', () => {
    expect(screen.getByText('Good standing')).toBeInTheDocument();
  });

  it('exposes a meter from 0 to 100', () => {
    const meter = screen.getByRole('meter');

    expect(meter).toHaveAttribute('aria-valuenow', '72');
    expect(meter).toHaveAttribute('aria-valuemin', '0');
    expect(meter).toHaveAttribute('aria-valuemax', '100');
  });
});

describe.each([
  [105, '100'],
  [-5, '0'],
])('TrustBadge with out-of-range score %i', (score, expected) => {
  beforeEach(() => {
    render(TrustBadge, { score, band: 'good' });
  });

  it('clamps the meter value', () => {
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', expected);
  });

  it('clamps the visible score and value text', () => {
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', `${expected} out of 100, Good standing`);
  });
});

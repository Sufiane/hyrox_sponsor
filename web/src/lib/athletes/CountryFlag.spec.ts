import { render, screen } from '@testing-library/svelte';
import CountryFlag from './CountryFlag.svelte';

describe('CountryFlag', () => {
  describe('when the country is null', () => {
    it('renders nothing', () => {
      const { container } = render(CountryFlag, { country: null });

      expect(container.querySelector('span')).toBeNull();
    });
  });

  describe('when the country is ES', () => {
    beforeEach(() => {
      render(CountryFlag, { country: 'ES' });
    });

    it('shows the code', () => {
      expect(screen.getByText('ES')).toBeInTheDocument();
    });

    it('titles the English name', () => {
      expect(screen.getByTitle('Spain')).toBeInTheDocument();
    });

    it('hides the emoji flag from assistive tech', () => {
      expect(screen.getByText('\u{1F1EA}\u{1F1F8}')).toHaveAttribute('aria-hidden', 'true');
    });
  });
});

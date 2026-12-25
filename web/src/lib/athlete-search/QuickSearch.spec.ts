import { render, screen } from '@testing-library/svelte';
import QuickSearch from './QuickSearch.svelte';

describe('QuickSearch', () => {
  beforeEach(() => {
    render(QuickSearch);
  });

  it('is a GET search form to /athletes', () => {
    const form = screen.getByRole('search');

    expect(form).toHaveAttribute('method', 'GET');
    expect(form).toHaveAttribute('action', '/athletes');
  });

  it('has a labelled q input and a submit button', () => {
    expect(screen.getByLabelText('Find an athlete to sponsor')).toHaveAttribute('name', 'q');
    expect(screen.getByRole('button', { name: 'Search' })).toHaveAttribute('type', 'submit');
  });
});

import { render, screen } from '@testing-library/svelte';
import ErrorPage from './+error.svelte';

const { page } = vi.hoisted(() => ({
  page: { status: 404, error: { message: 'Not found' } as { message: string } | null },
}));

vi.mock('$app/state', () => ({ page }));

describe('error page', () => {
  describe('when the page is not found', () => {
    beforeEach(() => {
      page.status = 404;
      render(ErrorPage);
    });

    it('shows a not found heading', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    });

    it('links home and to races', () => {
      expect(screen.getByRole('link', { name: 'Go to home' })).toHaveAttribute('href', '/');
      expect(screen.getByRole('link', { name: 'Browse races' })).toHaveAttribute('href', '/results');
    });

    it('is not an alert', () => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('when the server failed', () => {
    beforeEach(() => {
      page.status = 502;
      render(ErrorPage);
    });

    it('shows distinct copy as an alert', () => {
      expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Error 502');
    });
  });

  describe('when another client error occurred', () => {
    it('shows the error message', () => {
      page.status = 403;
      page.error = { message: 'Forbidden here' };

      render(ErrorPage);

      expect(screen.getByText('Forbidden here')).toBeInTheDocument();
    });
  });
});

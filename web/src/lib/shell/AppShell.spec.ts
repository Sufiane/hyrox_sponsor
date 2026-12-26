import { render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import AppShell from './AppShell.svelte';

const { page, session, staffSession } = vi.hoisted(() => ({
  page: { url: new URL('http://web.test/results') },
  session: { status: 'anonymous', athlete: null, logout: vi.fn() },
  staffSession: { status: 'anonymous', staff: null, logout: vi.fn() },
}));

vi.mock('$app/state', () => ({ page }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('../auth/session.svelte.ts', () => ({ session }));
vi.mock('../staff/staff-session.svelte.ts', () => ({ staffSession }));

const children = createRawSnippet(() => ({ render: (): string => '<p>page body</p>' }));

describe('AppShell', () => {
  beforeEach(() => {
    page.url = new URL('http://web.test/results');
    session.status = 'anonymous';
    staffSession.status = 'anonymous';
    render(AppShell, { children });
  });

  it('puts the skip link first in tab order, targeting main', async () => {
    const link = screen.getByRole('link', { name: 'Skip to main content' });

    expect(link).toHaveAttribute('href', '#main-content');
    expect(document.querySelector('a, button')).toBe(link);
  });

  it('has banner, one main, and contentinfo landmarks', () => {
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('renders the page inside main', () => {
    expect(screen.getByRole('main')).toHaveTextContent('page body');
  });

  it('marks the current section in the nav', () => {
    expect(screen.getByRole('link', { name: 'Races' })).toHaveAttribute('aria-current', 'page');
  });
});

import { render, screen, within } from '@testing-library/svelte';
import type { RenderResult } from '@testing-library/svelte';
import type { Mock } from 'vitest';
import userEvent from '@testing-library/user-event';
import { createFakeSession } from '../auth/test-session.ts';
import { createFakeStaffSession } from '../staff/test-staff-session.ts';
import type { NavMode } from './nav-model.ts';
import SiteHeader from './SiteHeader.svelte';

interface Options {
  mode: NavMode;
  pathname?: string;
}

interface SetupResult extends RenderResult<typeof SiteHeader> {
  session: ReturnType<typeof createFakeSession>;
  staffSession: ReturnType<typeof createFakeStaffSession>;
  goto: Mock;
}

function setup({ mode, pathname = '/' }: Options): SetupResult {
  const session = createFakeSession(mode === 'athlete' ? 'authenticated' : 'anonymous');
  const staffSession = createFakeStaffSession(mode === 'staff' ? 'authenticated' : 'anonymous');
  const goto = vi.fn();

  Object.assign(session, {
    athlete: {
      id: 'a1',
      name: 'Sam Kim',
      email: 'sam@example.com',
      isAdult: true,
      emailVerified: true,
    },
  });
  Object.assign(staffSession, { staff: { id: 's1', name: 'Staff Sue', email: 'sue@example.com' } });

  const view = render(SiteHeader, { mode, pathname, session, staffSession, goto });

  return { ...view, session, staffSession, goto };
}

function nav(): HTMLElement {
  return screen.getByRole('navigation');
}

function linkNames(): string[] {
  return within(nav())
    .getAllByRole('link')
    .map((link) => link.textContent?.trim() ?? '');
}

describe('SiteHeader', () => {
  describe('when anonymous', () => {
    it('shows public links plus Log in and Sign up', () => {
      setup({ mode: 'anon' });

      expect(linkNames()).toEqual(['Races', 'Auctions', 'Athletes', 'My bids', 'Log in', 'Sign up']);
      expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
      expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/signup');
    });

    it('shows no account links or logout', () => {
      setup({ mode: 'anon' });

      expect(screen.queryByRole('link', { name: 'My entries' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
    });

    it('links the wordmark home', () => {
      setup({ mode: 'anon' });

      expect(screen.getByRole('link', { name: 'Hyrox Sponsor' })).toHaveAttribute('href', '/');
    });
  });

  describe('when an athlete is signed in', () => {
    it('shows public links and the account sections', () => {
      setup({ mode: 'athlete' });

      expect(linkNames()).toEqual([
        'Races',
        'Auctions',
        'Athletes',
        'My bids',
        'My entries',
        'Payouts',
        'Proofs',
        'Floor prices',
        'Profile',
        'Privacy',
      ]);
      expect(screen.getByRole('link', { name: 'My entries' })).toHaveAttribute('href', '/account/entries');
      expect(screen.getByRole('link', { name: 'Payouts' })).toHaveAttribute('href', '/account/payouts');
      expect(screen.getByRole('link', { name: 'Proofs' })).toHaveAttribute('href', '/account/proofs');
      expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/account/profile');
      expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/account/privacy');
    });

    it('shows the athlete name', () => {
      setup({ mode: 'athlete' });

      expect(within(nav()).getByText('Sam Kim')).toBeInTheDocument();
    });

    it('logs out and returns home', async () => {
      const { session, goto } = setup({ mode: 'athlete' });

      await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

      expect(session.logout).toHaveBeenCalledTimes(1);
      expect(goto).toHaveBeenCalledWith('/');
    });

    it('never links to dev routes', () => {
      setup({ mode: 'athlete' });

      expect(document.querySelector('a[href^="/dev"]')).toBeNull();
    });
  });

  describe('when staff is signed in on a staff route', () => {
    it('shows only the staff links', () => {
      setup({ mode: 'staff', pathname: '/staff/proofs' });

      expect(screen.getByRole('navigation', { name: 'Staff' })).toBeInTheDocument();
      expect(linkNames()).toEqual(['Proofs', 'Bibs', 'Results', 'Blocked payouts', 'Race catalogue']);
      expect(screen.queryByRole('link', { name: 'Races' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Log in' })).toBeNull();
    });

    it('links the wordmark to the staff queue', () => {
      setup({ mode: 'staff', pathname: '/staff/proofs' });

      expect(screen.getByRole('link', { name: /Hyrox Sponsor/ })).toHaveAttribute('href', '/staff/proofs');
    });

    it('logs out and returns to the staff login', async () => {
      const { staffSession, goto } = setup({ mode: 'staff', pathname: '/staff/proofs' });

      await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

      expect(staffSession.logout).toHaveBeenCalledTimes(1);
      expect(goto).toHaveBeenCalledWith('/staff/login');
    });
  });

  describe('when the bar is minimal', () => {
    it('shows only the wordmark', () => {
      setup({ mode: 'minimal', pathname: '/staff/login' });

      expect(screen.getByRole('link', { name: 'Hyrox Sponsor' })).toBeInTheDocument();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    });
  });

  describe('active state', () => {
    it('marks the section of a nested path as current', () => {
      setup({ mode: 'anon', pathname: '/results/race-1' });

      expect(screen.getByRole('link', { name: 'Races' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'Athletes' })).not.toHaveAttribute('aria-current');
    });

    it('marks My entries, not Races, on the result submit page', () => {
      setup({ mode: 'athlete', pathname: '/results/submit/e1' });

      expect(screen.getByRole('link', { name: 'My entries' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'Races' })).not.toHaveAttribute('aria-current');
    });

    it('marks nothing current on the home page', () => {
      setup({ mode: 'anon', pathname: '/' });

      expect(document.querySelector('[aria-current]')).toBeNull();
    });
  });

  describe('mobile menu', () => {
    function button(): HTMLElement {
      return screen.getByRole('button', { name: 'Menu' });
    }

    it('starts closed and points at the nav', () => {
      setup({ mode: 'athlete' });

      expect(button()).toHaveAttribute('aria-expanded', 'false');
      expect(button()).toHaveAttribute('aria-controls', 'site-nav');
      expect(nav()).toHaveAttribute('id', 'site-nav');
      expect(nav()).toHaveClass('hidden');
    });

    describe('when the button is pressed', () => {
      it('opens the panel', async () => {
        setup({ mode: 'athlete' });

        await userEvent.click(button());

        expect(button()).toHaveAttribute('aria-expanded', 'true');
        expect(nav()).toHaveClass('flex');
        expect(nav()).not.toHaveClass('hidden');
      });

      it('closes it again on a second press', async () => {
        setup({ mode: 'athlete' });

        await userEvent.click(button());
        await userEvent.click(button());

        expect(button()).toHaveAttribute('aria-expanded', 'false');
      });
    });

    describe('when Escape is pressed while open', () => {
      it('closes the panel and returns focus to the button', async () => {
        setup({ mode: 'athlete' });

        await userEvent.click(button());
        screen.getByRole('link', { name: 'Payouts' }).focus();
        await userEvent.keyboard('{Escape}');

        expect(button()).toHaveAttribute('aria-expanded', 'false');
        expect(button()).toHaveFocus();
      });
    });

    describe('when Escape is pressed while closed', () => {
      it('leaves focus alone', async () => {
        setup({ mode: 'athlete' });

        screen.getByRole('link', { name: 'Payouts' }).focus();
        await userEvent.keyboard('{Escape}');

        expect(screen.getByRole('link', { name: 'Payouts' })).toHaveFocus();
      });
    });

    describe('when a link is chosen', () => {
      it('closes the panel', async () => {
        setup({ mode: 'athlete' });

        await userEvent.click(button());
        screen.getByRole('link', { name: 'Payouts' }).addEventListener('click', (event) => event.preventDefault());
        await userEvent.click(screen.getByRole('link', { name: 'Payouts' }));

        expect(button()).toHaveAttribute('aria-expanded', 'false');
      });
    });

    describe('when the path changes', () => {
      it('closes the panel', async () => {
        const { rerender } = setup({ mode: 'athlete', pathname: '/' });

        await userEvent.click(button());
        await rerender({ pathname: '/athletes' });

        expect(button()).toHaveAttribute('aria-expanded', 'false');
      });
    });
  });
});

import { homeHref, isActive, navGroups, resolveNavMode } from './nav-model.ts';
import type { NavLink } from './nav-model.ts';

describe('resolveNavMode', () => {
  describe('when the path is outside /staff', () => {
    it.each([
      ['authenticated', 'athlete'],
      ['anonymous', 'anon'],
      ['loading', 'pending'],
    ] as const)('maps athlete session %s to %s', (status, mode) => {
      expect(resolveNavMode('/results', status, 'anonymous')).toBe(mode);
    });

    it('ignores the staff session', () => {
      expect(resolveNavMode('/results', 'anonymous', 'authenticated')).toBe('anon');
    });
  });

  describe('when the path is under /staff', () => {
    it('shows the staff nav for an authenticated staff session', () => {
      expect(resolveNavMode('/staff/proofs', 'authenticated', 'authenticated')).toBe('staff');
    });

    it('keeps the staff nav, and so the logout, while the staff session is still loading', () => {
      expect(resolveNavMode('/staff/proofs', 'anonymous', 'loading')).toBe('staff');
    });

    it('shows the minimal bar once the staff session is anonymous', () => {
      expect(resolveNavMode('/staff/proofs', 'authenticated', 'anonymous')).toBe('minimal');
    });

    it('shows the minimal bar on the staff login page', () => {
      expect(resolveNavMode('/staff/login', 'anonymous', 'authenticated')).toBe('minimal');
    });
  });

  describe('when the path is /pay/<token>', () => {
    it.each(['authenticated', 'anonymous', 'loading'] as const)('shows the minimal bar for a %s session', (status) => {
      expect(resolveNavMode('/pay/abc', status, 'anonymous')).toBe('minimal');
    });

    it('does not treat /payouts as a recovery route', () => {
      expect(resolveNavMode('/payouts', 'anonymous', 'anonymous')).toBe('anon');
      expect(resolveNavMode('/account/payouts', 'authenticated', 'anonymous')).toBe('athlete');
    });
  });

  it('does not treat /staffing as a staff route', () => {
    expect(resolveNavMode('/staffing', 'anonymous', 'authenticated')).toBe('anon');
  });
});

describe('navGroups', () => {
  function hrefs(mode: Parameters<typeof navGroups>[0]): string[] {
    return navGroups(mode).flatMap((group) => group.map((link) => link.href));
  }

  it('gives anonymous visitors public links plus login and signup', () => {
    expect(hrefs('anon')).toEqual(['/results', '/auctions', '/athletes', '/bidder/bids', '/login', '/signup']);
  });

  it('gives athletes public links plus the account sections', () => {
    expect(hrefs('athlete')).toEqual([
      '/results',
      '/auctions',
      '/athletes',
      '/bidder/bids',
      '/account/entries',
      '/account/payouts',
      '/account/proofs',
      '/account/floor-prices',
      '/account/profile',
      '/account/privacy',
    ]);
  });

  it('gives staff only staff links', () => {
    expect(hrefs('staff')).toEqual([
      '/staff/proofs',
      '/staff/bibs',
      '/staff/results',
      '/staff/blocked-payouts',
      '/staff/races',
    ]);
  });

  it('gives pending sessions only public links', () => {
    expect(hrefs('pending')).toEqual(['/results', '/auctions', '/athletes', '/bidder/bids']);
  });

  it('marks my bids active on the detail route', () => {
    expect(isActive('/bidder/bids/auc_1', { href: '/bidder/bids', label: 'My bids' })).toBe(true);
  });

  it('gives the minimal bar no links', () => {
    expect(hrefs('minimal')).toEqual([]);
  });

  it.each(['anon', 'athlete', 'staff', 'pending', 'minimal'] as const)('never links to /dev in %s mode', (mode) => {
    expect(hrefs(mode).some((href) => href.startsWith('/dev'))).toBe(false);
  });
});

describe('isActive', () => {
  const races: NavLink = { href: '/results', label: 'Races', excludePrefixes: ['/results/submit'] };
  const entries: NavLink = { href: '/account/entries', label: 'My entries', extraPrefixes: ['/results/submit'] };

  it('matches the exact path', () => {
    expect(isActive('/results', races)).toBe(true);
  });

  it('matches nested paths', () => {
    expect(isActive('/results/race-1', races)).toBe(true);
  });

  it('does not match a sibling that only shares a prefix', () => {
    expect(isActive('/resultsx', races)).toBe(false);
  });

  it('does not match when the path is excluded', () => {
    expect(isActive('/results/submit/e1', races)).toBe(false);
  });

  it('matches extra prefixes', () => {
    expect(isActive('/results/submit/e1', entries)).toBe(true);
  });

  it('matches auction detail paths for the auctions link', () => {
    expect(isActive('/auctions/abc', { href: '/auctions', label: 'Auctions' })).toBe(true);
  });

  it('does not match unrelated paths', () => {
    expect(isActive('/athletes', races)).toBe(false);
  });
});

describe('staff nav', () => {
  const proofs = navGroups('staff')[0].find((link) => link.href === '/staff/proofs') as NavLink;

  describe('when the path is under the proofs console', () => {
    it('marks Proofs active', () => {
      expect(isActive('/staff/proofs', proofs)).toBe(true);
    });
  });

  describe('when the path is another staff console', () => {
    it('does not mark Proofs active', () => {
      expect(isActive('/staff/bibs', proofs)).toBe(false);
    });
  });
});

describe('homeHref', () => {
  it('sends staff to the proofs queue', () => {
    expect(homeHref('staff')).toBe('/staff/proofs');
  });

  it('sends everyone else to the root', () => {
    expect(homeHref('athlete')).toBe('/');
  });
});

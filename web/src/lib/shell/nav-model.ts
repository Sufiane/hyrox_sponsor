import { isRecoveryPath } from '../routing/recovery-headers.ts';
import type { SessionStatus } from '../auth/session.svelte.ts';
import type { StaffSessionStatus } from '../staff/staff-session.svelte.ts';

export type NavMode = 'anon' | 'athlete' | 'staff' | 'pending' | 'minimal';

export interface NavLink {
  href: string;
  label: string;
  emphasis?: boolean;
  extraPrefixes?: string[];
  excludePrefixes?: string[];
}

const PUBLIC_LINKS: NavLink[] = [
  { href: '/results', label: 'Races', excludePrefixes: ['/results/submit'] },
  { href: '/auctions', label: 'Auctions' },
  { href: '/athletes', label: 'Athletes' },
  { href: '/bidder/bids', label: 'My bids' },
];

const ATHLETE_LINKS: NavLink[] = [
  { href: '/account/entries', label: 'My entries', extraPrefixes: ['/results/submit'] },
  { href: '/account/payouts', label: 'Payouts' },
  { href: '/account/proofs', label: 'Proofs' },
  { href: '/account/floor-prices', label: 'Floor prices' },
  { href: '/account/profile', label: 'Profile' },
  { href: '/account/privacy', label: 'Privacy' },
];

const ANON_LINKS: NavLink[] = [
  { href: '/login', label: 'Log in' },
  { href: '/signup', label: 'Sign up', emphasis: true },
];

const STAFF_LINKS: NavLink[] = [
  { href: '/staff/proofs', label: 'Proofs' },
  { href: '/staff/bibs', label: 'Bibs' },
  { href: '/staff/results', label: 'Results' },
  { href: '/staff/blocked-payouts', label: 'Blocked payouts' },
  { href: '/staff/races', label: 'Race catalogue' },
];

const STAFF_LOGIN_PATH = '/staff/login';

function isStaffPath(pathname: string): boolean {
  return pathname === '/staff' || pathname.startsWith('/staff/');
}

export function resolveNavMode(
  pathname: string,
  athleteStatus: SessionStatus,
  staffStatus: StaffSessionStatus,
): NavMode {
  if (isStaffPath(pathname)) {
    return pathname !== STAFF_LOGIN_PATH && staffStatus !== 'anonymous' ? 'staff' : 'minimal';
  }

  if (isRecoveryPath(pathname)) {
    return 'minimal';
  }

  if (athleteStatus === 'authenticated') {
    return 'athlete';
  }

  return athleteStatus === 'anonymous' ? 'anon' : 'pending';
}

export function navGroups(mode: NavMode): NavLink[][] {
  switch (mode) {
    case 'anon':
      return [PUBLIC_LINKS, ANON_LINKS];
    case 'athlete':
      return [PUBLIC_LINKS, ATHLETE_LINKS];
    case 'staff':
      return [STAFF_LINKS];
    case 'pending':
      return [PUBLIC_LINKS];
    case 'minimal':
      return [];
  }
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isActive(pathname: string, link: NavLink): boolean {
  if (link.excludePrefixes?.some((prefix) => matchesPrefix(pathname, prefix))) {
    return false;
  }

  return [link.href, ...(link.extraPrefixes ?? [])].some((prefix) => matchesPrefix(pathname, prefix));
}

export function homeHref(mode: NavMode): string {
  return mode === 'staff' ? '/staff/proofs' : '/';
}

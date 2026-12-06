import type { Mock } from 'vitest';
import type { StaffSession, StaffSessionStatus } from './staff-session.svelte.ts';
import type { SessionStaff } from './staff-auth-types.ts';

export interface FakeStaffSession extends StaffSession {
  login: Mock<StaffSession['login']>;
  logout: Mock<StaffSession['logout']>;
  status: StaffSessionStatus;
}

export function createFakeStaffSession(status: StaffSessionStatus = 'anonymous'): FakeStaffSession {
  return {
    status,
    staff: null as SessionStaff | null,
    bootstrap: vi.fn<StaffSession['bootstrap']>(),
    login: vi.fn<StaffSession['login']>().mockResolvedValue(undefined),
    logout: vi.fn<StaffSession['logout']>().mockResolvedValue(undefined),
    refresh: vi.fn<StaffSession['refresh']>(),
    getAccessToken: () => null,
    isExpiringSoon: () => true,
  };
}

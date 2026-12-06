import type { StaffAuthApi } from './staff-auth-api.ts';
import { StaffApiError } from './staff-auth-types.ts';
import type { SessionStaff } from './staff-auth-types.ts';
import { createStaffSession } from './staff-session.svelte.ts';
import type { LockManagerLike } from './staff-session.svelte.ts';

const STAFF: SessionStaff = { id: '1', name: 'S', email: 's@b.co' };
const LOCK_NAME = 'hyrox-staff-session-refresh';

function createAuthApiFake(): { [Key in keyof StaffAuthApi]: ReturnType<typeof vi.fn> } {
  return {
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };
}

describe('createStaffSession', () => {
  let authApi: ReturnType<typeof createAuthApiFake>;
  let nowMs: number;
  let fetchMe: ReturnType<typeof vi.fn>;
  let locks: { request: ReturnType<typeof vi.fn> };

  function build(
    lockManager: LockManagerLike | null = locks as unknown as LockManagerLike,
  ): ReturnType<typeof createStaffSession> {
    return createStaffSession({
      authApi: authApi as unknown as StaffAuthApi,
      now: () => nowMs,
      locks: lockManager,
      fetchMe: fetchMe as unknown as (token: string) => Promise<SessionStaff | null>,
    });
  }

  beforeEach(() => {
    authApi = createAuthApiFake();
    nowMs = 1_000_000;
    fetchMe = vi.fn().mockResolvedValue(STAFF);
    locks = { request: vi.fn((_name: string, callback: () => Promise<unknown>) => callback()) };
  });

  describe('bootstrap', () => {
    describe('when the refresh succeeds', () => {
      it('becomes authenticated with the staff member', async () => {
        authApi.refresh.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });
        const session = build();

        await session.bootstrap();

        expect(session.status).toBe('authenticated');
        expect(session.getAccessToken()).toBe('tok');
        expect(session.staff).toEqual(STAFF);
        expect(fetchMe).toHaveBeenCalledWith('tok');
      });
    });

    describe('when the staff lookup fails', () => {
      it('stays authenticated with a null staff member', async () => {
        authApi.refresh.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });
        fetchMe.mockRejectedValue(new Error('boom'));
        const session = build();

        await session.bootstrap();

        expect(session.status).toBe('authenticated');
        expect(session.staff).toBeNull();
      });
    });

    describe('when the refresh answers 401', () => {
      it('becomes anonymous without a token', async () => {
        authApi.refresh.mockRejectedValue(new StaffApiError(401, 'invalid_refresh_token'));
        const session = build();

        await session.bootstrap();

        expect(session.status).toBe('anonymous');
        expect(session.getAccessToken()).toBeNull();
      });
    });

    describe('when the network fails', () => {
      it('becomes anonymous', async () => {
        authApi.refresh.mockRejectedValue(new StaffApiError(0, 'request_failed'));
        const session = build();

        await session.bootstrap();

        expect(session.status).toBe('anonymous');
      });
    });

    describe('when called twice', () => {
      it('refreshes once', async () => {
        authApi.refresh.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });
        const session = build();

        await Promise.all([session.bootstrap(), session.bootstrap()]);
        await session.bootstrap();

        expect(authApi.refresh).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('login', () => {
    describe('when the api accepts the credentials', () => {
      it('stores the token and staff member', async () => {
        authApi.login.mockResolvedValue({ accessToken: 'tok', expiresIn: 900, staff: STAFF });
        const session = build();

        await session.login('s@b.co', 'pw');

        expect(authApi.login).toHaveBeenCalledWith('s@b.co', 'pw');
        expect(session.status).toBe('authenticated');
        expect(session.getAccessToken()).toBe('tok');
        expect(session.staff).toEqual(STAFF);
      });
    });

    describe('when the api rejects the credentials', () => {
      it('propagates the error', async () => {
        authApi.login.mockRejectedValue(new StaffApiError(401, 'invalid_credentials'));
        const session = build();

        await expect(session.login('s@b.co', 'bad')).rejects.toMatchObject({
          status: 401,
          code: 'invalid_credentials',
        });
        expect(session.status).toBe('loading');
      });
    });
  });

  describe('refresh', () => {
    describe('when five calls run concurrently', () => {
      it('calls the api once and resolves all true', async () => {
        authApi.refresh.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });
        const session = build();

        const results = await Promise.all([1, 2, 3, 4, 5].map(() => session.refresh()));

        expect(results).toEqual([true, true, true, true, true]);
        expect(authApi.refresh).toHaveBeenCalledTimes(1);
      });
    });

    describe('when locks are provided', () => {
      it('requests the shared lock', async () => {
        authApi.refresh.mockResolvedValue({ accessToken: 'tok', expiresIn: 900 });

        await build().refresh();

        expect(locks.request).toHaveBeenCalledWith(LOCK_NAME, expect.any(Function));
      });
    });

    describe('when the refresh answers 401', () => {
      it('clears the session and returns false', async () => {
        authApi.refresh.mockResolvedValueOnce({ accessToken: 'tok', expiresIn: 900 });
        const session = build();
        await session.refresh();
        authApi.refresh.mockRejectedValue(new StaffApiError(401, 'invalid_refresh_token'));

        await expect(session.refresh()).resolves.toBe(false);

        expect(session.status).toBe('anonymous');
        expect(session.getAccessToken()).toBeNull();
        expect(session.staff).toBeNull();
      });
    });
  });

  describe('logout', () => {
    describe('when the api succeeds', () => {
      it('clears the session', async () => {
        authApi.login.mockResolvedValue({ accessToken: 'tok', expiresIn: 900, staff: STAFF });
        authApi.logout.mockResolvedValue(undefined);
        const session = build();
        await session.login('s@b.co', 'pw');

        await session.logout();

        expect(authApi.logout).toHaveBeenCalledTimes(1);
        expect(session.status).toBe('anonymous');
        expect(session.getAccessToken()).toBeNull();
      });
    });
  });

  describe('isExpiringSoon', () => {
    describe('when the token is within 30 seconds of expiry', () => {
      it('is true', async () => {
        authApi.login.mockResolvedValue({ accessToken: 'tok', expiresIn: 10, staff: STAFF });
        const session = build();

        await session.login('s@b.co', 'pw');

        expect(session.isExpiringSoon()).toBe(true);
      });
    });

    describe('when the token is fresh', () => {
      it('is false', async () => {
        authApi.login.mockResolvedValue({ accessToken: 'tok', expiresIn: 900, staff: STAFF });
        const session = build();

        await session.login('s@b.co', 'pw');

        expect(session.isExpiringSoon()).toBe(false);
      });
    });
  });
});

import type { BackendStaffAuth, BackendStaffAuthPayload, BackendStaffAuthResult } from './backend-staff-auth.ts';
import { clearRefreshToken, readRefreshToken, writeRefreshToken } from './refresh-cookie.ts';
import type { CookieJar, RefreshCookieConfig } from './refresh-cookie.ts';

const STAFF_REFRESH_COOKIE_NAME = 'hyrox_staff_refresh';
const STAFF_REFRESH_COOKIE_PATH = '/staff/session';

export interface StaffSessionHandlersDeps extends RefreshCookieConfig {
  backend: BackendStaffAuth;
}

export interface StaffSessionHandlers {
  login(request: Request, jar: CookieJar, clientIp: string | null): Promise<Response>;
  refresh(jar: CookieJar, clientIp: string | null): Promise<Response>;
  logout(jar: CookieJar, clientIp: string | null): Promise<Response>;
}

function readStaffRefreshToken(jar: CookieJar): string | null {
  return readRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME);
}

function writeStaffRefreshToken(jar: CookieJar, token: string, config: RefreshCookieConfig): void {
  writeRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME, STAFF_REFRESH_COOKIE_PATH, token, config);
}

function clearStaffRefreshToken(jar: CookieJar): void {
  clearRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME, STAFF_REFRESH_COOKIE_PATH);
}

function failure(status: number, code: string): Response {
  return Response.json({ statusCode: status, message: code }, { status });
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();

    return typeof body === 'object' && body != null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseLogin(body: Record<string, unknown> | null): [string, string] | null {
  if (typeof body?.email !== 'string' || typeof body.password !== 'string') {
    return null;
  }

  return [body.email, body.password];
}

export function createStaffSessionHandlers(deps: StaffSessionHandlersDeps): StaffSessionHandlers {
  const cookieConfig: RefreshCookieConfig = {
    secure: deps.secure,
    maxAgeSeconds: deps.maxAgeSeconds,
  };

  function grantResponse(result: BackendStaffAuthResult<BackendStaffAuthPayload>, jar: CookieJar): Response {
    if (!result.ok) {
      return failure(result.status, result.code);
    }

    writeStaffRefreshToken(jar, result.value.refreshToken, cookieConfig);

    return Response.json(
      {
        accessToken: result.value.accessToken,
        expiresIn: result.value.expiresIn,
        staff: result.value.staff,
      },
      { status: 200 },
    );
  }

  return {
    async login(request, jar, clientIp): Promise<Response> {
      const credentials = parseLogin(await readBody(request));

      if (credentials == null) {
        return failure(400, 'validation_failed');
      }

      return grantResponse(await deps.backend.login(...credentials, clientIp), jar);
    },

    async refresh(jar, clientIp): Promise<Response> {
      const token = readStaffRefreshToken(jar);

      if (token == null) {
        return failure(401, 'invalid_refresh_token');
      }

      const result = await deps.backend.refresh(token, clientIp);

      if (!result.ok) {
        if (result.status === 401) {
          clearStaffRefreshToken(jar);
        }

        return failure(result.status, result.code);
      }

      writeStaffRefreshToken(jar, result.value.refreshToken, cookieConfig);

      return Response.json({
        accessToken: result.value.accessToken,
        expiresIn: result.value.expiresIn,
      });
    },

    async logout(jar, clientIp): Promise<Response> {
      const token = readStaffRefreshToken(jar);

      if (token != null) {
        await deps.backend.logout(token, clientIp);
      }

      clearStaffRefreshToken(jar);

      return new Response(null, { status: 204 });
    },
  };
}

import type { SignupInput, VerificationPendingResult } from '../auth/auth-types.ts';
import type { BackendAuth, BackendAuthPayload, BackendAuthResult } from './backend-auth.ts';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './refresh-cookie.ts';
import { clearRefreshToken, readRefreshToken, writeRefreshToken } from './refresh-cookie.ts';
import type { CookieJar, RefreshCookieConfig } from './refresh-cookie.ts';

export interface SessionHandlersDeps extends RefreshCookieConfig {
  backend: BackendAuth;
}

export interface SessionHandlers {
  login(request: Request, jar: CookieJar, clientIp: string | null): Promise<Response>;
  signup(request: Request, jar: CookieJar, clientIp: string | null): Promise<Response>;
  verifyEmail(request: Request, clientIp: string | null): Promise<Response>;
  resendVerification(request: Request, clientIp: string | null): Promise<Response>;
  requestPasswordReset(request: Request, clientIp: string | null): Promise<Response>;
  confirmPasswordReset(request: Request, clientIp: string | null): Promise<Response>;
  refresh(jar: CookieJar, clientIp: string | null): Promise<Response>;
  logout(jar: CookieJar, clientIp: string | null): Promise<Response>;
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

function parseSignup(body: Record<string, unknown> | null): SignupInput | null {
  if (
    typeof body?.name !== 'string' ||
    typeof body.email !== 'string' ||
    typeof body.password !== 'string' ||
    typeof body.adultAttested !== 'boolean' ||
    typeof body.tosVersion !== 'string'
  ) {
    return null;
  }

  return {
    name: body.name,
    email: body.email,
    password: body.password,
    adultAttested: body.adultAttested,
    tosVersion: body.tosVersion,
  };
}

function parseToken(body: Record<string, unknown> | null): string | null {
  if (typeof body?.token !== 'string') {
    return null;
  }

  return body.token;
}

function parsePasswordReset(body: Record<string, unknown> | null): [string, string] | null {
  if (typeof body?.token !== 'string' || typeof body.newPassword !== 'string') {
    return null;
  }

  return [body.token, body.newPassword];
}

function parseEmail(body: Record<string, unknown> | null): string | null {
  if (typeof body?.email !== 'string') {
    return null;
  }

  return body.email;
}

export function createSessionHandlers(deps: SessionHandlersDeps): SessionHandlers {
  const cookieConfig: RefreshCookieConfig = {
    secure: deps.secure,
    maxAgeSeconds: deps.maxAgeSeconds,
  };

  function pendingResponse(result: BackendAuthResult<VerificationPendingResult>, okStatus: number): Response {
    if (!result.ok) {
      return failure(result.status, result.code);
    }

    return Response.json(result.value, { status: okStatus });
  }

  function grantResponse(result: BackendAuthResult<BackendAuthPayload>, jar: CookieJar, okStatus: number): Response {
    if (!result.ok) {
      return failure(result.status, result.code);
    }

    writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, result.value.refreshToken, cookieConfig);

    return Response.json(
      {
        accessToken: result.value.accessToken,
        expiresIn: result.value.expiresIn,
        athlete: result.value.athlete,
      },
      { status: okStatus },
    );
  }

  return {
    async login(request, jar, clientIp): Promise<Response> {
      const credentials = parseLogin(await readBody(request));

      if (credentials == null) {
        return failure(400, 'validation_failed');
      }

      return grantResponse(await deps.backend.login(...credentials, clientIp), jar, 200);
    },

    async signup(request, jar, clientIp): Promise<Response> {
      const input = parseSignup(await readBody(request));

      if (input == null) {
        return failure(400, 'validation_failed');
      }

      return pendingResponse(await deps.backend.signup(input, clientIp), 202);
    },

    async verifyEmail(request, clientIp): Promise<Response> {
      const token = parseToken(await readBody(request));

      if (token == null) {
        return failure(400, 'validation_failed');
      }

      const result = await deps.backend.verifyEmail(token, clientIp);

      if (!result.ok) {
        return failure(result.status, result.code);
      }

      return new Response(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store' },
      });
    },

    async resendVerification(request, clientIp): Promise<Response> {
      const email = parseEmail(await readBody(request));

      if (email == null) {
        return failure(400, 'validation_failed');
      }

      return pendingResponse(await deps.backend.resendVerification(email, clientIp), 202);
    },

    async requestPasswordReset(request, clientIp): Promise<Response> {
      const email = parseEmail(await readBody(request));

      if (email == null) {
        return failure(400, 'validation_failed');
      }

      const result = await deps.backend.requestPasswordReset(email, clientIp);

      if (!result.ok) {
        return failure(result.status, result.code);
      }

      return Response.json(result.value, { status: 202 });
    },

    async confirmPasswordReset(request, clientIp): Promise<Response> {
      const input = parsePasswordReset(await readBody(request));

      if (input == null) {
        return failure(400, 'validation_failed');
      }

      const result = await deps.backend.confirmPasswordReset(...input, clientIp);

      if (!result.ok) {
        return failure(result.status, result.code);
      }

      return new Response(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store' },
      });
    },

    async refresh(jar, clientIp): Promise<Response> {
      const token = readRefreshToken(jar, REFRESH_COOKIE_NAME);

      if (token == null) {
        return failure(401, 'invalid_refresh_token');
      }

      const result = await deps.backend.refresh(token, clientIp);

      if (!result.ok) {
        if (result.status === 401) {
          clearRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH);
        }

        return failure(result.status, result.code);
      }

      writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, result.value.refreshToken, cookieConfig);

      return Response.json({
        accessToken: result.value.accessToken,
        expiresIn: result.value.expiresIn,
      });
    },

    async logout(jar, clientIp): Promise<Response> {
      const token = readRefreshToken(jar, REFRESH_COOKIE_NAME);

      if (token != null) {
        await deps.backend.logout(token, clientIp);
      }

      clearRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH);

      return new Response(null, { status: 204 });
    },
  };
}

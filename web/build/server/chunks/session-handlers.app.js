import { a as writeRefreshToken, i as readRefreshToken, n as REFRESH_COOKIE_PATH, r as clearRefreshToken, t as REFRESH_COOKIE_NAME } from "./refresh-cookie.js";
import { t as errorCode } from "./error-code.js";
//#region src/lib/server/backend-auth.ts
async function post(deps, path, body, okStatus, clientIp) {
	const headers = { "Content-Type": "application/json" };
	if (clientIp != null) headers["X-Forwarded-For"] = clientIp;
	try {
		const response = await deps.fetchImpl(`${deps.baseUrl}${path}`, {
			method: "POST",
			headers,
			body: JSON.stringify(body)
		});
		if (response.status !== okStatus) return {
			ok: false,
			status: response.status,
			code: await errorCode(response)
		};
		if (okStatus === 204) return {
			ok: true,
			value: void 0
		};
		return {
			ok: true,
			value: await response.json()
		};
	} catch {
		return {
			ok: false,
			status: 502,
			code: "request_failed"
		};
	}
}
function createBackendAuth(deps) {
	return {
		login: (email, password, clientIp) => post(deps, "/auth/login", {
			email,
			password
		}, 200, clientIp),
		signup: (input, clientIp) => post(deps, "/auth/signup", input, 202, clientIp),
		verifyEmail: (token, clientIp) => post(deps, "/auth/verify-email", { token }, 204, clientIp),
		resendVerification: (email, clientIp) => post(deps, "/auth/verification-email/resend", { email }, 202, clientIp),
		refresh: (refreshToken, clientIp) => post(deps, "/auth/refresh", { refreshToken }, 200, clientIp),
		async logout(refreshToken, clientIp) {
			await post(deps, "/auth/logout", { refreshToken }, 204, clientIp);
		}
	};
}
//#endregion
//#region src/lib/server/session-handlers.ts
function failure(status, code) {
	return Response.json({
		statusCode: status,
		message: code
	}, { status });
}
async function readBody(request) {
	try {
		const body = await request.json();
		return typeof body === "object" && body != null ? body : null;
	} catch {
		return null;
	}
}
function parseLogin(body) {
	if (typeof body?.email !== "string" || typeof body.password !== "string") return null;
	return [body.email, body.password];
}
function parseSignup(body) {
	if (typeof body?.name !== "string" || typeof body.email !== "string" || typeof body.password !== "string" || typeof body.adultAttested !== "boolean" || typeof body.tosVersion !== "string") return null;
	return {
		name: body.name,
		email: body.email,
		password: body.password,
		adultAttested: body.adultAttested,
		tosVersion: body.tosVersion
	};
}
function parseToken(body) {
	if (typeof body?.token !== "string") return null;
	return body.token;
}
function parseEmail(body) {
	if (typeof body?.email !== "string") return null;
	return body.email;
}
function createSessionHandlers(deps) {
	const cookieConfig = {
		secure: deps.secure,
		maxAgeSeconds: deps.maxAgeSeconds
	};
	function pendingResponse(result, okStatus) {
		if (!result.ok) return failure(result.status, result.code);
		return Response.json(result.value, { status: okStatus });
	}
	function grantResponse(result, jar, okStatus) {
		if (!result.ok) return failure(result.status, result.code);
		writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, result.value.refreshToken, cookieConfig);
		return Response.json({
			accessToken: result.value.accessToken,
			expiresIn: result.value.expiresIn,
			athlete: result.value.athlete
		}, { status: okStatus });
	}
	return {
		async login(request, jar, clientIp) {
			const credentials = parseLogin(await readBody(request));
			if (credentials == null) return failure(400, "validation_failed");
			return grantResponse(await deps.backend.login(...credentials, clientIp), jar, 200);
		},
		async signup(request, jar, clientIp) {
			const input = parseSignup(await readBody(request));
			if (input == null) return failure(400, "validation_failed");
			return pendingResponse(await deps.backend.signup(input, clientIp), 202);
		},
		async verifyEmail(request, clientIp) {
			const token = parseToken(await readBody(request));
			if (token == null) return failure(400, "validation_failed");
			const result = await deps.backend.verifyEmail(token, clientIp);
			if (!result.ok) return failure(result.status, result.code);
			return new Response(null, {
				status: 204,
				headers: { "Cache-Control": "no-store" }
			});
		},
		async resendVerification(request, clientIp) {
			const email = parseEmail(await readBody(request));
			if (email == null) return failure(400, "validation_failed");
			return pendingResponse(await deps.backend.resendVerification(email, clientIp), 202);
		},
		async refresh(jar, clientIp) {
			const token = readRefreshToken(jar, REFRESH_COOKIE_NAME);
			if (token == null) return failure(401, "invalid_refresh_token");
			const result = await deps.backend.refresh(token, clientIp);
			if (!result.ok) {
				if (result.status === 401) clearRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH);
				return failure(result.status, result.code);
			}
			writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, result.value.refreshToken, cookieConfig);
			return Response.json({
				accessToken: result.value.accessToken,
				expiresIn: result.value.expiresIn
			});
		},
		async logout(jar, clientIp) {
			const token = readRefreshToken(jar, REFRESH_COOKIE_NAME);
			if (token != null) await deps.backend.logout(token, clientIp);
			clearRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH);
			return new Response(null, { status: 204 });
		}
	};
}
//#endregion
//#region src/lib/server/session-handlers.app.ts
var sessionHandlers = createSessionHandlers({
	backend: createBackendAuth({
		baseUrl: "http://localhost:3000",
		fetchImpl: fetch
	}),
	secure: true,
	maxAgeSeconds: 2592e3
});
//#endregion
export { sessionHandlers as t };

//# sourceMappingURL=session-handlers.app.js.map
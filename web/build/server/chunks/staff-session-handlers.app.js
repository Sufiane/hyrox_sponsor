import { a as writeRefreshToken, i as readRefreshToken, r as clearRefreshToken } from "./refresh-cookie.js";
import { t as errorCode } from "./error-code.js";
//#region src/lib/server/backend-staff-auth.ts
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
function createBackendStaffAuth(deps) {
	return {
		login: (email, password, clientIp) => post(deps, "/staff/auth/login", {
			email,
			password
		}, 200, clientIp),
		refresh: (refreshToken, clientIp) => post(deps, "/staff/auth/refresh", { refreshToken }, 200, clientIp),
		async logout(refreshToken, clientIp) {
			await post(deps, "/staff/auth/logout", { refreshToken }, 204, clientIp);
		}
	};
}
//#endregion
//#region src/lib/server/staff-session-handlers.ts
var STAFF_REFRESH_COOKIE_NAME = "hyrox_staff_refresh";
var STAFF_REFRESH_COOKIE_PATH = "/staff/session";
function readStaffRefreshToken(jar) {
	return readRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME);
}
function writeStaffRefreshToken(jar, token, config) {
	writeRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME, STAFF_REFRESH_COOKIE_PATH, token, config);
}
function clearStaffRefreshToken(jar) {
	clearRefreshToken(jar, STAFF_REFRESH_COOKIE_NAME, STAFF_REFRESH_COOKIE_PATH);
}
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
function createStaffSessionHandlers(deps) {
	const cookieConfig = {
		secure: deps.secure,
		maxAgeSeconds: deps.maxAgeSeconds
	};
	function grantResponse(result, jar) {
		if (!result.ok) return failure(result.status, result.code);
		writeStaffRefreshToken(jar, result.value.refreshToken, cookieConfig);
		return Response.json({
			accessToken: result.value.accessToken,
			expiresIn: result.value.expiresIn,
			staff: result.value.staff
		}, { status: 200 });
	}
	return {
		async login(request, jar, clientIp) {
			const credentials = parseLogin(await readBody(request));
			if (credentials == null) return failure(400, "validation_failed");
			return grantResponse(await deps.backend.login(...credentials, clientIp), jar);
		},
		async refresh(jar, clientIp) {
			const token = readStaffRefreshToken(jar);
			if (token == null) return failure(401, "invalid_refresh_token");
			const result = await deps.backend.refresh(token, clientIp);
			if (!result.ok) {
				if (result.status === 401) clearStaffRefreshToken(jar);
				return failure(result.status, result.code);
			}
			writeStaffRefreshToken(jar, result.value.refreshToken, cookieConfig);
			return Response.json({
				accessToken: result.value.accessToken,
				expiresIn: result.value.expiresIn
			});
		},
		async logout(jar, clientIp) {
			const token = readStaffRefreshToken(jar);
			if (token != null) await deps.backend.logout(token, clientIp);
			clearStaffRefreshToken(jar);
			return new Response(null, { status: 204 });
		}
	};
}
//#endregion
//#region src/lib/server/staff-session-handlers.app.ts
var staffSessionHandlers = createStaffSessionHandlers({
	backend: createBackendStaffAuth({
		baseUrl: "http://localhost:3000",
		fetchImpl: fetch
	}),
	secure: true,
	maxAgeSeconds: 604800
});
//#endregion
export { staffSessionHandlers as t };

//# sourceMappingURL=staff-session-handlers.app.js.map
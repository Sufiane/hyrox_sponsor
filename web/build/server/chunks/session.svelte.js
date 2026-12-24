import { t as errorCode } from "./error-code.js";
import "./server2.js";
import { t as AuthApiError } from "./auth-types.js";
//#region src/lib/auth/auth-api.ts
async function send(options, path, body) {
	const fetchImpl = options.fetchImpl ?? fetch;
	const init = body === void 0 ? {
		method: "POST",
		credentials: "same-origin"
	} : {
		method: "POST",
		credentials: "same-origin",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body)
	};
	let response;
	try {
		response = await fetchImpl(path, init);
	} catch {
		throw new AuthApiError(0, "request_failed");
	}
	if (!response.ok) throw new AuthApiError(response.status, await errorCode(response));
	if (response.status === 204) return;
	return await response.json();
}
function createAuthApi(options = {}) {
	return {
		login: (email, password) => send(options, "/session/login", {
			email,
			password
		}),
		signup: (input) => send(options, "/session/signup", input),
		verifyEmail: (token) => send(options, "/session/verify-email", { token }),
		resendVerification: (email) => send(options, "/session/resend-verification", { email }),
		refresh: () => send(options, "/session/refresh"),
		async logout() {
			try {
				await (options.fetchImpl ?? fetch)("/session/logout", {
					method: "POST",
					credentials: "same-origin"
				});
			} catch {
				return;
			}
		}
	};
}
//#endregion
//#region src/lib/auth/session.svelte.ts
var LOCK_NAME = "hyrox-session-refresh";
var EXPIRY_MARGIN_MS = 3e4;
async function fetchAthlete(token) {
	const response = await fetch(`http://localhost:3000/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
	if (!response.ok) return null;
	const body = await response.json();
	return {
		id: body.id,
		name: body.name,
		email: body.email,
		isAdult: body.isAdult,
		emailVerified: body.emailVerified
	};
}
function createSession(deps) {
	const now = deps.now ?? Date.now;
	const locks = deps.locks ?? null;
	const fetchMe = deps.fetchMe ?? fetchAthlete;
	let status = "loading";
	let athlete = null;
	let accessToken = null;
	let expiresAt = 0;
	let inflight = null;
	let bootstrapped = null;
	function hold(grant) {
		accessToken = grant.accessToken;
		expiresAt = now() + grant.expiresIn * 1e3;
		status = "authenticated";
	}
	function clear() {
		accessToken = null;
		expiresAt = 0;
		athlete = null;
		status = "anonymous";
	}
	function isExpiringSoon() {
		return accessToken == null || expiresAt - now() < EXPIRY_MARGIN_MS;
	}
	function failSoft() {
		if (accessToken == null) status = "anonymous";
		return false;
	}
	async function callRefresh() {
		try {
			hold(await deps.authApi.refresh());
			return true;
		} catch (error) {
			if (error instanceof AuthApiError && error.status === 401) {
				clear();
				return false;
			}
			return failSoft();
		}
	}
	function refresh() {
		if (inflight != null) return inflight;
		inflight = (locks == null ? callRefresh() : locks.request(LOCK_NAME, callRefresh).catch(failSoft)).finally(() => {
			inflight = null;
		});
		return inflight;
	}
	async function runBootstrap() {
		if (!await refresh() || accessToken == null) return;
		try {
			athlete = await fetchMe(accessToken);
		} catch {
			athlete = null;
		}
	}
	function bootstrap() {
		bootstrapped ??= runBootstrap();
		return bootstrapped;
	}
	async function login(email, password) {
		const grant = await deps.authApi.login(email, password);
		hold(grant);
		athlete = grant.athlete;
	}
	async function signup(input) {
		return deps.authApi.signup(input);
	}
	async function verifyEmail(token) {
		await deps.authApi.verifyEmail(token);
	}
	async function resendVerification(email) {
		return deps.authApi.resendVerification(email);
	}
	async function logout() {
		await deps.authApi.logout().catch(() => void 0);
		clear();
	}
	return {
		get status() {
			return status;
		},
		get athlete() {
			return athlete;
		},
		bootstrap,
		login,
		signup,
		verifyEmail,
		resendVerification,
		logout,
		refresh,
		getAccessToken: () => accessToken,
		isExpiringSoon
	};
}
var session = createSession({
	authApi: createAuthApi(),
	locks: typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : null
});
//#endregion
export { session as t };

//# sourceMappingURL=session.svelte.js.map
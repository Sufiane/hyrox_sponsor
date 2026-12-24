import { t as errorCode } from "./error-code.js";
import "./server2.js";
//#region src/lib/staff/staff-auth-types.ts
var StaffApiError = class extends Error {
	status;
	code;
	constructor(status, code) {
		super(code);
		this.status = status;
		this.code = code;
		this.name = "StaffApiError";
	}
};
//#endregion
//#region src/lib/staff/staff-auth-api.ts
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
		throw new StaffApiError(0, "request_failed");
	}
	if (!response.ok) throw new StaffApiError(response.status, await errorCode(response));
	if (response.status === 204) return;
	return await response.json();
}
function createStaffAuthApi(options = {}) {
	return {
		login: (email, password) => send(options, "/staff/session/login", {
			email,
			password
		}),
		refresh: () => send(options, "/staff/session/refresh"),
		async logout() {
			try {
				await (options.fetchImpl ?? fetch)("/staff/session/logout", {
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
//#region src/lib/staff/staff-session.svelte.ts
var LOCK_NAME = "hyrox-staff-session-refresh";
var EXPIRY_MARGIN_MS = 3e4;
async function fetchStaff(token) {
	const response = await fetch(`http://localhost:3000/staff/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
	if (!response.ok) return null;
	const body = await response.json();
	return {
		id: body.id,
		name: body.name,
		email: body.email
	};
}
function createStaffSession(deps) {
	const now = deps.now ?? Date.now;
	const locks = deps.locks ?? null;
	const fetchMe = deps.fetchMe ?? fetchStaff;
	let status = "loading";
	let staff = null;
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
		staff = null;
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
			if (error instanceof StaffApiError && error.status === 401) {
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
			staff = await fetchMe(accessToken);
		} catch {
			staff = null;
		}
	}
	function bootstrap() {
		bootstrapped ??= runBootstrap();
		return bootstrapped;
	}
	async function login(email, password) {
		const grant = await deps.authApi.login(email, password);
		hold(grant);
		staff = grant.staff;
	}
	async function logout() {
		await deps.authApi.logout().catch(() => void 0);
		clear();
	}
	return {
		get status() {
			return status;
		},
		get staff() {
			return staff;
		},
		bootstrap,
		login,
		logout,
		refresh,
		getAccessToken: () => accessToken,
		isExpiringSoon
	};
}
var staffSession = createStaffSession({
	authApi: createStaffAuthApi(),
	locks: typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : null
});
//#endregion
export { staffSession as t };

//# sourceMappingURL=staff-session.svelte.js.map
import { n as NotAuthenticatedError } from "./auth-types.js";
//#region src/lib/auth/authed-fetch.ts
function createAuthedFetch(options) {
	const { session } = options;
	async function ensureToken() {
		if (session.getAccessToken() == null || session.isExpiringSoon()) await session.refresh();
		const token = session.getAccessToken();
		if (token == null) throw new NotAuthenticatedError();
		return token;
	}
	function send(input, init, token) {
		const headers = new Headers(init?.headers);
		headers.set("Authorization", `Bearer ${token}`);
		return (options.fetchImpl ?? fetch)(input, {
			...init,
			headers
		});
	}
	return async (input, init) => {
		const usedToken = await ensureToken();
		const response = await send(input, init, usedToken);
		if (response.status !== 401) return response;
		const rotated = session.getAccessToken();
		if ((rotated == null || rotated === usedToken) && !await session.refresh()) throw new NotAuthenticatedError();
		const token = session.getAccessToken();
		if (token == null) throw new NotAuthenticatedError();
		return send(input, init, token);
	};
}
//#endregion
export { createAuthedFetch as t };

//# sourceMappingURL=authed-fetch.js.map
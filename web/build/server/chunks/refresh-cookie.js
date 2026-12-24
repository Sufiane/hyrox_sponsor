//#region src/lib/server/client-ip.ts
function resolveClientIp(getClientAddress) {
	try {
		const address = getClientAddress().trim();
		return address === "" ? null : address;
	} catch {
		return null;
	}
}
//#endregion
//#region src/lib/server/refresh-cookie.ts
var REFRESH_COOKIE_NAME = "hyrox_refresh";
var REFRESH_COOKIE_PATH = "/session";
function readRefreshToken(jar, cookieName) {
	const token = jar.get(cookieName);
	return token == null || token === "" ? null : token;
}
function writeRefreshToken(jar, cookieName, cookiePath, token, config) {
	jar.set(cookieName, token, {
		path: cookiePath,
		httpOnly: true,
		sameSite: "strict",
		secure: config.secure,
		maxAge: config.maxAgeSeconds
	});
}
function clearRefreshToken(jar, cookieName, cookiePath) {
	jar.delete(cookieName, { path: cookiePath });
}
//#endregion
export { writeRefreshToken as a, readRefreshToken as i, REFRESH_COOKIE_PATH as n, resolveClientIp as o, clearRefreshToken as r, REFRESH_COOKIE_NAME as t };

//# sourceMappingURL=refresh-cookie.js.map
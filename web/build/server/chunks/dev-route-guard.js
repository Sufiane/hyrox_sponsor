//#region src/lib/routing/dev-route-guard.ts
function decodeLeniently(pathname) {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return pathname.replace(/%([0-9a-f]{2})/gi, (_match, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
	}
}
function normalise(pathname) {
	return decodeLeniently(pathname).toLowerCase().replace(/\/{2,}/g, "/");
}
function isBlockedDevPath(pathname, isDevelopment) {
	if (isDevelopment) return false;
	const normalised = normalise(pathname);
	return normalised === "/dev" || normalised.startsWith("/dev/");
}
//#endregion
export { isBlockedDevPath as t };

//# sourceMappingURL=dev-route-guard.js.map
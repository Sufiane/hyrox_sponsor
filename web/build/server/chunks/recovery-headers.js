//#region src/lib/routing/recovery-headers.ts
var RECOVERY_HEADERS = {
	"X-Robots-Tag": "noindex, nofollow, noarchive",
	"Referrer-Policy": "no-referrer",
	"Cache-Control": "no-store"
};
function isRecoveryPath(pathname) {
	const lower = pathname.toLowerCase();
	return lower === "/pay" || lower.startsWith("/pay/");
}
//#endregion
export { isRecoveryPath as n, RECOVERY_HEADERS as t };

//# sourceMappingURL=recovery-headers.js.map
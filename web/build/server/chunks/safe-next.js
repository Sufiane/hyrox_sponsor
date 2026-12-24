//#region src/lib/auth/safe-next.ts
var PARSE_ORIGIN = "http://safe-next.invalid";
function safeNext(raw) {
	if (raw == null || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
	if (/\p{Cc}/u.test(raw) || new URL(raw, PARSE_ORIGIN).origin !== PARSE_ORIGIN) return "/";
	return raw;
}
//#endregion
export { safeNext as t };

//# sourceMappingURL=safe-next.js.map
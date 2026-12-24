//#region src/lib/auth/error-code.ts
var GENERIC_CODE = "request_failed";
async function errorCode(response) {
	try {
		const message = (await response.json()).message;
		return typeof message === "string" ? message : GENERIC_CODE;
	} catch {
		return GENERIC_CODE;
	}
}
//#endregion
export { errorCode as t };

//# sourceMappingURL=error-code.js.map
import { t as errorCode } from "./error-code.js";
import { n as NotAuthenticatedError } from "./auth-types.js";
//#region src/lib/results/api-result.ts
var REQUEST_FAILED = {
	ok: false,
	status: 502,
	code: "request_failed"
};
async function sendJson(fetchImpl, url, init) {
	let response;
	try {
		response = await fetchImpl(url, init);
	} catch (error) {
		if (error instanceof NotAuthenticatedError) return {
			ok: false,
			status: 401,
			code: "not_authenticated"
		};
		return REQUEST_FAILED;
	}
	if (!response.ok) return {
		ok: false,
		status: response.status,
		code: await errorCode(response)
	};
	try {
		return {
			ok: true,
			value: await response.json()
		};
	} catch {
		return REQUEST_FAILED;
	}
}
async function sendNoContent(fetchImpl, url, init) {
	let response;
	try {
		response = await fetchImpl(url, init);
	} catch (error) {
		if (error instanceof NotAuthenticatedError) return {
			ok: false,
			status: 401,
			code: "not_authenticated"
		};
		return REQUEST_FAILED;
	}
	if (!response.ok) return {
		ok: false,
		status: response.status,
		code: await errorCode(response)
	};
	if (response.status !== 204) return REQUEST_FAILED;
	return {
		ok: true,
		value: void 0
	};
}
//#endregion
export { sendJson as n, sendNoContent as r, REQUEST_FAILED as t };

//# sourceMappingURL=api-result.js.map
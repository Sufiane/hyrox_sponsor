import { t as session } from "./session.svelte.js";
import { t as createAuthedFetch } from "./authed-fetch.js";
import { n as sendJson } from "./api-result.js";
//#region src/lib/entries/entry-api.ts
function createEntryApi(baseUrl, authedFetch) {
	return { logRace(athleteId, input) {
		return sendJson(authedFetch, `${baseUrl}/athletes/${encodeURIComponent(athleteId)}/race-entries`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(input)
		});
	} };
}
//#endregion
//#region src/lib/entries/verification-api.ts
function createVerificationApi(baseUrl, authedFetch) {
	return { getVerification(raceEntryId) {
		return sendJson(authedFetch, `${baseUrl}/race-entries/${encodeURIComponent(raceEntryId)}/verification`, { method: "GET" });
	} };
}
//#endregion
//#region src/lib/entries/authed-entry-api.ts
var API_BASE_URL = "http://localhost:3000";
function authedEntryApi() {
	return createEntryApi(API_BASE_URL, createAuthedFetch({ session }));
}
function authedVerificationApi() {
	return createVerificationApi(API_BASE_URL, createAuthedFetch({ session }));
}
//#endregion
export { authedEntryApi as n, authedVerificationApi as r, API_BASE_URL as t };

//# sourceMappingURL=authed-entry-api.js.map
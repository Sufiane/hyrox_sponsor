import { t as session } from "./session.svelte.js";
import { t as createAuthedFetch } from "./authed-fetch.js";
import { n as sendJson } from "./api-result.js";
//#region src/lib/results/result-submit-api.ts
function createResultSubmitApi(baseUrl, authedFetch) {
	const resultPath = (raceEntryId) => `${baseUrl}/race-entries/${encodeURIComponent(raceEntryId)}/result`;
	return {
		submitResult(raceEntryId, input) {
			const body = new FormData();
			body.set("finishTimeSeconds", String(input.finishTimeSeconds));
			const proofUrl = input.proofUrl?.trim();
			if (proofUrl != null && proofUrl !== "") body.set("proofUrl", proofUrl);
			if (input.photo != null) body.set("photo", input.photo);
			return sendJson(authedFetch, resultPath(raceEntryId), {
				method: "PUT",
				body
			});
		},
		getOwnResult(raceEntryId) {
			return sendJson(authedFetch, resultPath(raceEntryId), { method: "GET" });
		},
		listOwnEntries() {
			return sendJson(authedFetch, `${baseUrl}/race-entries`, { method: "GET" });
		}
	};
}
//#endregion
//#region src/lib/results/authed-results-api.ts
function authedResultSubmitApi() {
	return createResultSubmitApi("http://localhost:3000", createAuthedFetch({ session }));
}
//#endregion
export { authedResultSubmitApi as t };

//# sourceMappingURL=authed-results-api.js.map
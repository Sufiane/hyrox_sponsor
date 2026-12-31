import { n as sendJson } from "./api-result.js";
//#region src/lib/results/results-api.ts
function createResultsApi(options) {
	const fetchImpl = options.fetchImpl ?? fetch;
	const get = (path) => sendJson(fetchImpl, `${options.baseUrl}${path}`, { method: "GET" });
	return {
		listRaces(cursor) {
			const query = cursor == null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
			return get(`/public/races${query}`);
		},
		getRace(raceId) {
			return get(`/public/races/${encodeURIComponent(raceId)}`);
		},
		listResults(raceId, params) {
			const query = new URLSearchParams({
				division: params.division,
				limit: String(50),
				offset: String((params.page - 1) * 50)
			});
			return get(`/public/races/${encodeURIComponent(raceId)}/results?${query}`);
		}
	};
}
//#endregion
export { createResultsApi as t };

//# sourceMappingURL=results-api.js.map
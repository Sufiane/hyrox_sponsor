import { t as error } from "./exports.js";
import { n as sendJson } from "./api-result.js";
import { t as MAX_RESULTS_OFFSET } from "./results-types.js";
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
//#region src/lib/results/public-results-api.server.ts
function publicResultsApi(fetchImpl) {
	return createResultsApi({
		baseUrl: "http://localhost:3000",
		fetchImpl
	});
}
//#endregion
//#region src/lib/results/results-loaders.ts
var MAX_PAGE = Math.floor(MAX_RESULTS_OFFSET / 50) + 1;
var WHOLE_NUMBER = /^\d{1,6}$/;
function unwrap(result) {
	if (result.ok) return result.value;
	if (result.status === 404 || result.status === 400) error(404, "Not found");
	error(502, "Results are unavailable right now");
}
function parsePage(raw) {
	if (raw == null || !WHOLE_NUMBER.test(raw)) return 1;
	return Math.min(Math.max(Number(raw), 1), MAX_PAGE);
}
function pickDivision(raw, race) {
	const known = race.divisions.find((entry) => entry.division === raw);
	if (known != null) return known.division;
	return race.divisions[0]?.division ?? null;
}
async function loadRaceList(api, url) {
	const cursor = url.searchParams.get("cursor") ?? void 0;
	const list = unwrap(await api.listRaces(cursor));
	return {
		races: list.items,
		nextCursor: list.nextCursor
	};
}
async function loadRacePage(api, raceId, url) {
	const race = unwrap(await api.getRace(raceId));
	const division = pickDivision(url.searchParams.get("division"), race);
	const page = parsePage(url.searchParams.get("page"));
	if (division == null) return {
		race,
		division,
		page,
		results: null
	};
	return {
		race,
		division,
		page,
		results: unwrap(await api.listResults(raceId, {
			division,
			page
		}))
	};
}
//#endregion
export { loadRacePage as n, publicResultsApi as r, loadRaceList as t };

//# sourceMappingURL=results-loaders.js.map
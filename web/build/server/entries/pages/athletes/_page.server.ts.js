import { t as resolveClientIp } from "../../../chunks/client-ip.js";
import { a as ATHLETE_SEARCH_TRUST_BANDS, i as ATHLETE_SEARCH_SORTS, s as defaultDirFor } from "../../../chunks/athlete-search.js";
import { n as sendJson, t as REQUEST_FAILED } from "../../../chunks/api-result.js";
import { t as publicResultsApi } from "../../../chunks/public-results-api.server.js";
import { r as parseSearchParams } from "../../../chunks/athlete-search-url.js";
//#region src/lib/athlete-search/athlete-search-api.ts
var BANDS = ATHLETE_SEARCH_TRUST_BANDS;
var DEFAULT_SORT = ATHLETE_SEARCH_SORTS[0];
function isRecord(value) {
	return typeof value === "object" && value !== null;
}
function isTrust(value) {
	return isRecord(value) && typeof value.score === "number" && typeof value.band === "string" && BANDS.includes(value.band);
}
function isItem(value) {
	return isRecord(value) && typeof value.id === "string" && typeof value.displayName === "string" && (value.country === null || typeof value.country === "string") && isTrust(value.trust) && typeof value.lifetimeSponsorshipCents === "number" && typeof value.upcomingRaceCount === "number" && typeof value.hasOpenAuctions === "boolean";
}
function isPage(value) {
	return isRecord(value) && Array.isArray(value.items) && value.items.every(isItem) && (value.nextCursor === null || typeof value.nextCursor === "string");
}
function toQueryString(params) {
	const query = new URLSearchParams();
	if (params.q !== "") query.set("q", params.q);
	if (params.raceId != null) query.set("raceId", params.raceId);
	if (params.division != null) query.set("division", params.division);
	if (params.hasOpenAuctions) query.set("hasOpenAuctions", "true");
	if (params.gender != null) query.set("gender", params.gender);
	if (params.raceWithinDays != null) query.set("raceWithinDays", String(params.raceWithinDays));
	if (params.trustBand != null) query.set("trustBand", params.trustBand);
	if (params.country != null) query.set("country", params.country);
	if (params.sort !== DEFAULT_SORT) query.set("sort", params.sort);
	if (params.dir !== defaultDirFor(params.sort)) query.set("dir", params.dir);
	if (params.cursor != null) query.set("cursor", params.cursor);
	return query.toString();
}
function createAthleteSearchApi(options) {
	const fetchImpl = options.fetchImpl ?? fetch;
	const headers = options.clientIp == null ? {} : { "X-Forwarded-For": options.clientIp };
	return { async search(params) {
		const queryString = toQueryString(params);
		const url = `${options.baseUrl}/public/athletes${queryString === "" ? "" : `?${queryString}`}`;
		const result = await sendJson(fetchImpl, url, {
			method: "GET",
			headers
		});
		if (!result.ok) return result;
		if (!isPage(result.value)) return REQUEST_FAILED;
		return {
			ok: true,
			value: result.value
		};
	} };
}
//#endregion
//#region src/lib/athlete-search/athlete-search-api.server.ts
function publicAthleteSearchApi(fetchImpl, clientIp) {
	return createAthleteSearchApi({
		baseUrl: "http://localhost:3000",
		fetchImpl,
		clientIp
	});
}
//#endregion
//#region src/lib/athlete-search/athlete-search-loader.ts
var MAX_RACE_PAGES = 5;
function statusFor(httpStatus) {
	if (httpStatus === 429) return "rate_limited";
	if (httpStatus === 400) return "invalid";
	return "unavailable";
}
async function loadRaces(api) {
	const races = [];
	let cursor;
	try {
		for (let i = 0; i < MAX_RACE_PAGES; i++) {
			const result = await api.listRaces(cursor);
			if (!result.ok) return races;
			races.push(...result.value.items);
			if (result.value.nextCursor == null) return races;
			cursor = result.value.nextCursor;
		}
	} catch {
		return races;
	}
	return races;
}
async function loadAthleteSearch(api, racesApi, search) {
	const params = parseSearchParams(search);
	const [result, races] = await Promise.all([api.search(params), loadRaces(racesApi)]);
	if (result.ok) return {
		params,
		status: "ok",
		page: result.value,
		races
	};
	return {
		params,
		status: statusFor(result.status),
		page: null,
		races
	};
}
//#endregion
//#region src/routes/athletes/+page.server.ts
var load = ({ fetch, url, getClientAddress }) => loadAthleteSearch(publicAthleteSearchApi(fetch, resolveClientIp(getClientAddress)), publicResultsApi(fetch), url.searchParams);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
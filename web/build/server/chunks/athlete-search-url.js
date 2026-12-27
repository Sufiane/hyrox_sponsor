import { a as ATHLETE_SEARCH_TRUST_BANDS, i as ATHLETE_SEARCH_SORTS, n as ATHLETE_SEARCH_GENDERS, o as RACE_DIVISIONS, r as ATHLETE_SEARCH_RACE_WITHIN_DAYS, s as defaultDirFor, t as ATHLETE_SEARCH_DIRS } from "./athlete-search.js";
import { r as isCountryCode } from "./country.js";
//#region src/lib/athlete-search/athlete-search-url.ts
var MAX_CURSOR_LENGTH = 200;
var MAX_RACE_ID_LENGTH = 64;
var DEFAULT_SORT = ATHLETE_SEARCH_SORTS[0];
function asDivision(value) {
	return RACE_DIVISIONS.find((division) => division === value) ?? null;
}
function asSort(value) {
	return ATHLETE_SEARCH_SORTS.find((sort) => sort === value) ?? DEFAULT_SORT;
}
function asDir(value, sort) {
	return ATHLETE_SEARCH_DIRS.find((dir) => dir === value) ?? defaultDirFor(sort);
}
function asGender(value) {
	return ATHLETE_SEARCH_GENDERS.find((gender) => gender === value) ?? null;
}
function asTrustBand(value) {
	return ATHLETE_SEARCH_TRUST_BANDS.find((band) => band === value) ?? null;
}
function asRaceWithinDays(value) {
	return ATHLETE_SEARCH_RACE_WITHIN_DAYS.find((days) => String(days) === value) ?? null;
}
function asCountry(value) {
	const code = value?.toUpperCase() ?? "";
	return isCountryCode(code) ? code : null;
}
function boundedOrNull(value, maxLength) {
	if (value == null || value === "" || value.length > maxLength) return null;
	return value;
}
function withRaceGuard(sort, raceId) {
	return sort === "finish" && raceId == null ? DEFAULT_SORT : sort;
}
function parseSearchParams(search) {
	const hasOpen = search.get("hasOpenAuctions");
	const raceId = boundedOrNull(search.get("raceId"), MAX_RACE_ID_LENGTH);
	const requestedSort = asSort(search.get("sort"));
	const sort = withRaceGuard(requestedSort, raceId);
	const dir = sort === requestedSort ? asDir(search.get("dir"), sort) : defaultDirFor(sort);
	return {
		q: (search.get("q") ?? "").trim().slice(0, 50),
		raceId,
		division: asDivision(search.get("division")),
		hasOpenAuctions: hasOpen === "1" || hasOpen === "true",
		gender: asGender(search.get("gender")),
		raceWithinDays: asRaceWithinDays(search.get("raceWithinDays")),
		trustBand: asTrustBand(search.get("trustBand")),
		country: asCountry(search.get("country")),
		sort,
		dir,
		cursor: boundedOrNull(search.get("cursor"), MAX_CURSOR_LENGTH)
	};
}
function hasActiveFilters(params) {
	return params.raceId != null || params.division != null || params.gender != null || params.raceWithinDays != null || params.trustBand != null || params.country != null || params.hasOpenAuctions;
}
function buildSearchHref(params, patch) {
	const next = {
		...params,
		...patch
	};
	if (!("cursor" in patch)) next.cursor = null;
	const sortBefore = next.sort;
	next.sort = withRaceGuard(next.sort, next.raceId);
	if (("sort" in patch || next.sort !== sortBefore) && !("dir" in patch)) next.dir = defaultDirFor(next.sort);
	const query = new URLSearchParams();
	if (next.q !== "") query.set("q", next.q);
	if (next.raceId != null) query.set("raceId", next.raceId);
	if (next.division != null) query.set("division", next.division);
	if (next.hasOpenAuctions) query.set("hasOpenAuctions", "1");
	if (next.gender != null) query.set("gender", next.gender);
	if (next.raceWithinDays != null) query.set("raceWithinDays", String(next.raceWithinDays));
	if (next.trustBand != null) query.set("trustBand", next.trustBand);
	if (next.country != null) query.set("country", next.country);
	if (next.sort !== DEFAULT_SORT) query.set("sort", next.sort);
	if (next.dir !== defaultDirFor(next.sort)) query.set("dir", next.dir);
	if (next.cursor != null) query.set("cursor", next.cursor);
	const queryString = query.toString();
	return queryString === "" ? "/athletes" : `/athletes?${queryString}`;
}
//#endregion
export { hasActiveFilters as n, parseSearchParams as r, buildSearchHref as t };

//# sourceMappingURL=athlete-search-url.js.map
import { t as BODY_ZONES } from "./body-zone.js";
import { n as PUBLIC_AUCTION_STATUS_FILTERS } from "./public-auction.js";
//#region src/lib/auctions/auction-list-url.ts
var MAX_ID_LENGTH = 64;
var MAX_CURSOR_LENGTH = 200;
function boundedOrUndefined(value, maxLength) {
	if (value == null || value === "" || value.length > maxLength) return;
	return value;
}
function parseAuctionListParams(search) {
	const params = {};
	const raceId = boundedOrUndefined(search.get("raceId"), MAX_ID_LENGTH);
	const athleteId = boundedOrUndefined(search.get("athleteId"), MAX_ID_LENGTH);
	const cursor = boundedOrUndefined(search.get("cursor"), MAX_CURSOR_LENGTH);
	const zone = BODY_ZONES.find((candidate) => candidate === search.get("zone"));
	const status = PUBLIC_AUCTION_STATUS_FILTERS.find((candidate) => candidate === search.get("status"));
	if (raceId != null) params.raceId = raceId;
	if (athleteId != null) params.athleteId = athleteId;
	if (zone != null) params.zone = zone;
	if (status != null) params.status = status;
	if (cursor != null) params.cursor = cursor;
	return params;
}
function auctionListHref(params) {
	const query = new URLSearchParams();
	for (const key of [
		"raceId",
		"athleteId",
		"zone",
		"status",
		"cursor"
	]) {
		const value = params[key];
		if (value != null) query.set(key, value);
	}
	const queryString = query.toString();
	return queryString === "" ? "/auctions" : `/auctions?${queryString}`;
}
//#endregion
export { parseAuctionListParams as n, auctionListHref as t };

//# sourceMappingURL=auction-list-url.js.map
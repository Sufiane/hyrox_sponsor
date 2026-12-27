import { n as sendJson, t as REQUEST_FAILED } from "./api-result.js";
import { t as BODY_ZONES } from "./body-zone.js";
import { r as PUBLIC_ZONE_STATES, t as PUBLIC_AUCTION_STATUSES } from "./public-auction.js";
//#region src/lib/auctions/public-auction-api.ts
function isRecord(value) {
	return typeof value === "object" && value !== null;
}
function isNullableNumber(value) {
	return value === null || typeof value === "number";
}
function isSummary(value) {
	return isRecord(value) && typeof value.id === "string" && typeof value.zone === "string" && BODY_ZONES.includes(value.zone) && PUBLIC_ZONE_STATES.includes(value.state) && PUBLIC_AUCTION_STATUSES.includes(value.status) && typeof value.openAt === "string" && typeof value.closeAt === "string" && typeof value.floorPriceCents === "number" && isNullableNumber(value.currentBidCents) && typeof value.bidCount === "number" && isNullableNumber(value.minNextBidCents) && isRecord(value.athlete) && typeof value.athlete.id === "string" && typeof value.athlete.displayName === "string" && (value.athlete.country === null || typeof value.athlete.country === "string") && isRecord(value.race) && typeof value.race.id === "string" && typeof value.race.name === "string" && typeof value.race.location === "string" && typeof value.race.date === "string" && typeof value.race.timezone === "string" && typeof value.race.division === "string";
}
function isBid(value) {
	return isRecord(value) && typeof value.amountCents === "number" && typeof value.placedAt === "string" && typeof value.bidderLabel === "string" && typeof value.leading === "boolean";
}
function isDetail(value) {
	return isSummary(value) && Array.isArray(value.bids) && value.bids.every(isBid) && typeof value.bidsTruncated === "boolean" && typeof value.serverNow === "string";
}
function isList(value) {
	return isRecord(value) && Array.isArray(value.items) && value.items.every(isSummary) && (value.nextCursor === null || typeof value.nextCursor === "string") && typeof value.serverNow === "string";
}
function toQueryString(params) {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) if (value != null) query.set(key, String(value));
	return query.toString();
}
function createPublicAuctionApi(options) {
	const fetchImpl = options.fetchImpl ?? fetch;
	const headers = options.clientIp == null ? {} : { "X-Forwarded-For": options.clientIp };
	return {
		async list(params) {
			const queryString = toQueryString(params);
			const url = `${options.baseUrl}/public/auctions${queryString === "" ? "" : `?${queryString}`}`;
			const result = await sendJson(fetchImpl, url, {
				method: "GET",
				headers
			});
			if (!result.ok) return result;
			return isList(result.value) ? {
				ok: true,
				value: result.value
			} : REQUEST_FAILED;
		},
		async get(auctionId) {
			const url = `${options.baseUrl}/public/auctions/${encodeURIComponent(auctionId)}`;
			const result = await sendJson(fetchImpl, url, {
				method: "GET",
				headers,
				cache: "no-store"
			});
			if (!result.ok) return result;
			return isDetail(result.value) ? {
				ok: true,
				value: result.value
			} : REQUEST_FAILED;
		}
	};
}
//#endregion
//#region src/lib/auctions/public-auction-api.server.ts
function publicAuctionApi(fetchImpl, clientIp) {
	return createPublicAuctionApi({
		baseUrl: "http://localhost:3000",
		fetchImpl,
		clientIp
	});
}
//#endregion
export { publicAuctionApi as t };

//# sourceMappingURL=public-auction-api.server.js.map
import { t as resolveClientIp } from "../../../chunks/client-ip.js";
import { n as parseAuctionListParams } from "../../../chunks/auction-list-url.js";
import { t as publicAuctionApi } from "../../../chunks/public-auction-api.server.js";
//#region src/lib/auctions/auction-list-loader.ts
function statusFor(httpStatus) {
	if (httpStatus === 429) return "rate_limited";
	if (httpStatus === 400) return "invalid";
	return "unavailable";
}
async function loadAuctionList(api, search) {
	const params = parseAuctionListParams(search);
	const result = await api.list(params);
	if (result.ok) return {
		params,
		status: "ok",
		page: result.value
	};
	return {
		params,
		status: statusFor(result.status),
		page: null
	};
}
//#endregion
//#region src/routes/auctions/+page.server.ts
var load = ({ fetch, url, getClientAddress }) => loadAuctionList(publicAuctionApi(fetch, resolveClientIp(getClientAddress)), url.searchParams);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
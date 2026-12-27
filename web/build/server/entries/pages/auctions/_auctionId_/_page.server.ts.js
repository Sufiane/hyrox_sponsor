import { t as error } from "../../../../chunks/exports.js";
import { t as resolveClientIp } from "../../../../chunks/client-ip.js";
import { t as publicAuctionApi } from "../../../../chunks/public-auction-api.server.js";
//#region src/lib/auctions/auction-detail-loader.ts
async function loadAuctionDetail(api, auctionId) {
	const result = await api.get(auctionId);
	if (result.ok) return result.value;
	if (result.status === 404 || result.status === 400) error(404, "Not found");
	error(502, "Auction is unavailable right now");
}
//#endregion
//#region src/routes/auctions/[auctionId]/+page.server.ts
var load = ({ fetch, params, getClientAddress }) => loadAuctionDetail(publicAuctionApi(fetch, resolveClientIp(getClientAddress)), params.auctionId);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
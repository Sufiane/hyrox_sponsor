import { t as error } from "../../../../chunks/exports.js";
import { n as sendJson, t as REQUEST_FAILED } from "../../../../chunks/api-result.js";
import { t as BODY_ZONES } from "../../../../chunks/body-zone.js";
//#region src/lib/athletes/athlete-profile-api.ts
var ZONE_STATES = [
	"available",
	"held",
	"sponsored"
];
var BANDS = [
	"low",
	"building",
	"good",
	"excellent"
];
function isRecord(value) {
	return typeof value === "object" && value !== null;
}
function isResult(value) {
	return isRecord(value) && typeof value.finishTimeSeconds === "number" && typeof value.verified === "boolean";
}
function isZone(value) {
	return isRecord(value) && typeof value.zone === "string" && BODY_ZONES.includes(value.zone) && typeof value.state === "string" && ZONE_STATES.includes(value.state) && (value.auctionId === null || typeof value.auctionId === "string");
}
function isZoneList(value) {
	return Array.isArray(value) && value.length === BODY_ZONES.length && value.every(isZone) && new Set(value.map((entry) => entry.zone)).size === BODY_ZONES.length;
}
function isEntry(value) {
	return isRecord(value) && typeof value.raceId === "string" && typeof value.raceName === "string" && typeof value.location === "string" && typeof value.date === "string" && typeof value.timezone === "string" && typeof value.division === "string" && (value.result === null || isResult(value.result)) && (value.zones === null || isZoneList(value.zones));
}
function isTrust(value) {
	return isRecord(value) && typeof value.score === "number" && typeof value.band === "string" && BANDS.includes(value.band);
}
function isProfile(value) {
	return isRecord(value) && typeof value.displayName === "string" && (value.country === null || typeof value.country === "string") && isTrust(value.trust) && typeof value.lifetimeSponsorshipCents === "number" && typeof value.entriesTruncated === "boolean" && Array.isArray(value.entries) && value.entries.every(isEntry);
}
function createAthleteProfileApi(options) {
	const fetchImpl = options.fetchImpl ?? fetch;
	return { async getProfile(athleteId) {
		const result = await sendJson(fetchImpl, `${options.baseUrl}/public/athletes/${encodeURIComponent(athleteId)}`, { method: "GET" });
		if (!result.ok) return result;
		if (!isProfile(result.value)) return REQUEST_FAILED;
		return {
			ok: true,
			value: result.value
		};
	} };
}
//#endregion
//#region src/lib/athletes/athlete-profile-api.server.ts
function publicAthleteProfileApi(fetchImpl) {
	return createAthleteProfileApi({
		baseUrl: "http://localhost:3000",
		fetchImpl
	});
}
//#endregion
//#region src/lib/athletes/profile-loader.ts
async function loadProfilePage(api, athleteId) {
	const result = await api.getProfile(athleteId);
	if (result.ok) return result.value;
	if (result.status === 404 || result.status === 400) error(404, "Not found");
	error(502, "Profile is unavailable right now");
}
//#endregion
//#region src/routes/athletes/[athleteId]/+page.server.ts
var load = ({ fetch, params }) => loadProfilePage(publicAthleteProfileApi(fetch), params.athleteId);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
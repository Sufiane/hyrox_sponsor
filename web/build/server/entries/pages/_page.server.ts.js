import { t as publicResultsApi } from "../../chunks/public-results-api.server.js";
//#region src/lib/results/home-races-loader.ts
var UPCOMING_LIMIT = 3;
var DAY_MS = 864e5;
async function loadHomeRaces(api, now) {
	const startOfToday = now - now % DAY_MS;
	try {
		const result = await api.listRaces();
		if (!result.ok) return { upcomingRaces: [] };
		return { upcomingRaces: result.value.items.filter((race) => new Date(race.date).getTime() >= startOfToday).sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime()).slice(0, UPCOMING_LIMIT) };
	} catch {
		return { upcomingRaces: [] };
	}
}
//#endregion
//#region src/routes/+page.server.ts
var load = ({ fetch }) => loadHomeRaces(publicResultsApi(fetch), Date.now());
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
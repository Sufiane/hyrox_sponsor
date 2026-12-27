import { t as publicResultsApi } from "../../../../chunks/public-results-api.server.js";
import { n as loadRacePage } from "../../../../chunks/results-loaders.js";
//#region src/routes/results/[raceId]/+page.server.ts
var load = ({ fetch, params, url }) => loadRacePage(publicResultsApi(fetch), params.raceId, url);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
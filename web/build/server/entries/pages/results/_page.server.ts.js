import { t as publicResultsApi } from "../../../chunks/public-results-api.server.js";
import { t as loadRaceList } from "../../../chunks/results-loaders.js";
//#region src/routes/results/+page.server.ts
var load = ({ fetch, url }) => loadRaceList(publicResultsApi(fetch), url);
//#endregion
export { load };

//# sourceMappingURL=_page.server.ts.js.map
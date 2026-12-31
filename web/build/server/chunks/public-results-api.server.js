import { t as createResultsApi } from "./results-api.js";
//#region src/lib/results/public-results-api.server.ts
function publicResultsApi(fetchImpl) {
	return createResultsApi({
		baseUrl: "http://localhost:3000",
		fetchImpl
	});
}
//#endregion
export { publicResultsApi as t };

//# sourceMappingURL=public-results-api.server.js.map
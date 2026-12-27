import { t as error } from "../chunks/exports.js";
import { t as isBlockedDevPath } from "../chunks/dev-route-guard.js";
//#region src/hooks.server.ts
var handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	if (isBlockedDevPath(event.url.pathname, false) && response.status !== 404) error(404, "Not found");
	return response;
};
//#endregion
export { handle };

//# sourceMappingURL=hooks.server.js.map
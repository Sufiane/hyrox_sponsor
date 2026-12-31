import { t as error } from "../chunks/exports.js";
import { n as isRecoveryPath, t as RECOVERY_HEADERS } from "../chunks/recovery-headers.js";
import { t as isBlockedDevPath } from "../chunks/dev-route-guard.js";
//#region src/hooks.server.ts
var handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	if (isBlockedDevPath(event.url.pathname, false) && response.status !== 404) error(404, "Not found");
	if (isRecoveryPath(event.url.pathname)) for (const [name, value] of Object.entries(RECOVERY_HEADERS)) response.headers.set(name, value);
	return response;
};
//#endregion
export { handle };

//# sourceMappingURL=hooks.server.js.map
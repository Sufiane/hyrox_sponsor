import { t as isBlockedDevPath } from "../chunks/dev-route-guard.js";
//#region src/hooks.ts
var NOT_FOUND_PATH = "/__not-found__";
var reroute = ({ url }) => {
	if (isBlockedDevPath(url.pathname, false)) return NOT_FOUND_PATH;
};
//#endregion
export { NOT_FOUND_PATH, reroute };

//# sourceMappingURL=hooks.universal.js.map
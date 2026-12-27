import { t as resolveClientIp } from "../../../../chunks/client-ip.js";
import { t as sessionHandlers } from "../../../../chunks/session-handlers.app.js";
//#region src/routes/session/refresh/+server.ts
var POST = ({ cookies, getClientAddress }) => sessionHandlers.refresh(cookies, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
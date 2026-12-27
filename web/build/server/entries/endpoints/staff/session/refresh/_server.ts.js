import { t as resolveClientIp } from "../../../../../chunks/client-ip.js";
import { t as staffSessionHandlers } from "../../../../../chunks/staff-session-handlers.app.js";
//#region src/routes/staff/session/refresh/+server.ts
var POST = ({ cookies, getClientAddress }) => staffSessionHandlers.refresh(cookies, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
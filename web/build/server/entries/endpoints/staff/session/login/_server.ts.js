import { t as resolveClientIp } from "../../../../../chunks/client-ip.js";
import { t as staffSessionHandlers } from "../../../../../chunks/staff-session-handlers.app.js";
//#region src/routes/staff/session/login/+server.ts
var POST = ({ request, cookies, getClientAddress }) => staffSessionHandlers.login(request, cookies, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
import { o as resolveClientIp } from "../../../../chunks/refresh-cookie.js";
import { t as sessionHandlers } from "../../../../chunks/session-handlers.app.js";
//#region src/routes/session/verify-email/+server.ts
var POST = ({ request, getClientAddress }) => sessionHandlers.verifyEmail(request, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
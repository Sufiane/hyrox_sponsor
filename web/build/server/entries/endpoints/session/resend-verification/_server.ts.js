import { o as resolveClientIp } from "../../../../chunks/refresh-cookie.js";
import { t as sessionHandlers } from "../../../../chunks/session-handlers.app.js";
//#region src/routes/session/resend-verification/+server.ts
var POST = ({ request, getClientAddress }) => sessionHandlers.resendVerification(request, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
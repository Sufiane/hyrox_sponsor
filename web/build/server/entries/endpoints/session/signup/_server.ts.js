import { o as resolveClientIp } from "../../../../chunks/refresh-cookie.js";
import { t as sessionHandlers } from "../../../../chunks/session-handlers.app.js";
//#region src/routes/session/signup/+server.ts
var POST = ({ request, cookies, getClientAddress }) => sessionHandlers.signup(request, cookies, resolveClientIp(getClientAddress));
//#endregion
export { POST };

//# sourceMappingURL=_server.ts.js.map
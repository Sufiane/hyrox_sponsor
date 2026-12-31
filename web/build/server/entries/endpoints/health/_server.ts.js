import { r as json } from "../../../chunks/exports.js";
//#region src/routes/health/+server.ts
var GET = () => json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
//#endregion
export { GET };

//# sourceMappingURL=_server.ts.js.map
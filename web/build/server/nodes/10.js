import * as server from '../entries/pages/athletes/_athleteId_/_page.server.ts.js';

export const index = 10;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/athletes/_athleteId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/athletes/[athleteId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/10.QIC_oNYH.js","_app/immutable/chunks/Busi6G1T.js","_app/immutable/chunks/CSrPYmIn.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/chunks/C2IhtV0p.js","_app/immutable/chunks/BhydReTo.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/DFxShK0x.js","_app/immutable/chunks/avYh876d.js","_app/immutable/chunks/C7tenKQE.js","_app/immutable/chunks/D0L3HjBB.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/C7vpMOk_.js","_app/immutable/chunks/BaNbYf_w.js","_app/immutable/chunks/tDAd1vIX.js","_app/immutable/chunks/L1uHfHnh.js"];
export const stylesheets = ["_app/immutable/assets/TrustBadge.9sqjsicj.css"];
export const fonts = [];

import * as server from '../entries/pages/athletes/_page.server.ts.js';

export const index = 9;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/athletes/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/athletes/+page.server.ts";
export const imports = ["_app/immutable/nodes/9.C7xED13F.js","_app/immutable/chunks/Busi6G1T.js","_app/immutable/chunks/vvriUTJh.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/CSrPYmIn.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/chunks/C2IhtV0p.js","_app/immutable/chunks/BhydReTo.js","_app/immutable/chunks/dJLOcSiV.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/CWQX3Q-j.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/DFxShK0x.js","_app/immutable/chunks/avYh876d.js"];
export const stylesheets = ["_app/immutable/assets/TrustBadge.9sqjsicj.css"];
export const fonts = [];

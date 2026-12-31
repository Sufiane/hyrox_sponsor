import * as server from '../entries/pages/athletes/_page.server.ts.js';

export const index = 11;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/athletes/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/athletes/+page.server.ts";
export const imports = ["_app/immutable/nodes/11.DB7_lRgY.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/DH90cbTx.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/DCIg95qC.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/chunks/shSmGwM5.js","_app/immutable/chunks/BEyXFIaj.js","_app/immutable/chunks/dJLOcSiV.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/DYOEsdFW.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/-ASOEWmW.js","_app/immutable/chunks/DCvWgejk.js","_app/immutable/chunks/BfPaSgSB.js"];
export const stylesheets = ["_app/immutable/assets/TrustBadge.9sqjsicj.css"];
export const fonts = [];

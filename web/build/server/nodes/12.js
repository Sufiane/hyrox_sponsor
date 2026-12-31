import * as server from '../entries/pages/athletes/_athleteId_/_page.server.ts.js';

export const index = 12;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/athletes/_athleteId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/athletes/[athleteId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/12.CKkXss8f.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/DCIg95qC.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/chunks/shSmGwM5.js","_app/immutable/chunks/BEyXFIaj.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/GyeYIL7p.js","_app/immutable/chunks/-ASOEWmW.js","_app/immutable/chunks/DCvWgejk.js","_app/immutable/chunks/BfPaSgSB.js","_app/immutable/chunks/C7tenKQE.js","_app/immutable/chunks/2WF5w-Gh.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/Bca3PYRq.js","_app/immutable/chunks/BaNbYf_w.js","_app/immutable/chunks/tDAd1vIX.js"];
export const stylesheets = ["_app/immutable/assets/TrustBadge.9sqjsicj.css"];
export const fonts = [];

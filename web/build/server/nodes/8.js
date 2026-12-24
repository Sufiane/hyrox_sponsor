import * as server from '../entries/pages/athletes/_athleteId_/_page.server.ts.js';

export const index = 8;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/athletes/_athleteId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/athletes/[athleteId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/8.DkUi0zho.js","_app/immutable/chunks/CMtocR6k.js","_app/immutable/chunks/CeT3dvie.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/chunks/BsoNLp44.js","_app/immutable/chunks/BII_EAiC.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/D2ke6Ua4.js","_app/immutable/chunks/C7tenKQE.js","_app/immutable/chunks/CRSRItX6.js","_app/immutable/chunks/BaNbYf_w.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/8tN3--bh.js"];
export const stylesheets = ["_app/immutable/assets/TrustBadge.9sqjsicj.css"];
export const fonts = [];

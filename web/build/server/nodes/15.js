import * as server from '../entries/pages/results/_raceId_/_page.server.ts.js';

export const index = 15;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/results/_raceId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/results/[raceId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/15.CpNfwvvb.js","_app/immutable/chunks/CMtocR6k.js","_app/immutable/chunks/BII_EAiC.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/C7tenKQE.js"];
export const stylesheets = [];
export const fonts = [];

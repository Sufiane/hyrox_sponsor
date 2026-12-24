import * as server from '../entries/pages/results/_page.server.ts.js';

export const index = 14;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/results/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/results/+page.server.ts";
export const imports = ["_app/immutable/nodes/14.CyfddEKW.js","_app/immutable/chunks/CMtocR6k.js","_app/immutable/chunks/BII_EAiC.js","_app/immutable/chunks/4EWoqrIr.js"];
export const stylesheets = [];
export const fonts = [];

import * as server from '../entries/pages/results/_page.server.ts.js';

export const index = 23;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/results/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/results/+page.server.ts";
export const imports = ["_app/immutable/nodes/23.CdOuFD8V.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/DYOEsdFW.js","_app/immutable/chunks/BEyXFIaj.js"];
export const stylesheets = [];
export const fonts = [];

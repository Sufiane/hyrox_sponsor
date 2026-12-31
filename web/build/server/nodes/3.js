import * as server from '../entries/pages/_page.server.ts.js';

export const index = 3;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/+page.server.ts";
export const imports = ["_app/immutable/nodes/3.cpmmmnny.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/D8Lwx6c5.js","_app/immutable/chunks/Wjf3Ne7h.js","_app/immutable/chunks/2I7RzDez.js","_app/immutable/chunks/BEyXFIaj.js","_app/immutable/chunks/5N5n-Pmx.js","_app/immutable/chunks/DTeMyStI.js","_app/immutable/chunks/B2HB5Fx7.js","_app/immutable/chunks/4eKA4kOF.js","_app/immutable/chunks/D1NCOTmX.js","_app/immutable/chunks/4EWoqrIr.js"];
export const stylesheets = [];
export const fonts = [];

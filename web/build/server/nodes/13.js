import * as server from '../entries/pages/auctions/_page.server.ts.js';

export const index = 13;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/auctions/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/auctions/+page.server.ts";
export const imports = ["_app/immutable/nodes/13.DeVPQZsY.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/BEyXFIaj.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/DYOEsdFW.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/tDAd1vIX.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/CHplGk8x.js","_app/immutable/chunks/BtvStPFD.js"];
export const stylesheets = [];
export const fonts = [];

import * as server from '../entries/pages/_page.server.ts.js';

export const index = 3;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/+page.server.ts";
export const imports = ["_app/immutable/nodes/3.BOjtBYrZ.js","_app/immutable/chunks/Busi6G1T.js","_app/immutable/chunks/CX_fK1mV.js","_app/immutable/chunks/Wjf3Ne7h.js","_app/immutable/chunks/2I7RzDez.js","_app/immutable/chunks/BhydReTo.js","_app/immutable/chunks/AtYk1Ddm.js","_app/immutable/chunks/DTeMyStI.js","_app/immutable/chunks/B2HB5Fx7.js","_app/immutable/chunks/Dm-JaNYy.js","_app/immutable/chunks/s6Vh5fcl.js","_app/immutable/chunks/4EWoqrIr.js"];
export const stylesheets = [];
export const fonts = [];

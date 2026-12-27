import * as server from '../entries/pages/results/_page.server.ts.js';

export const index = 18;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/results/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/results/+page.server.ts";
export const imports = ["_app/immutable/nodes/18.BYrJ7Mpo.js","_app/immutable/chunks/Busi6G1T.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/CWQX3Q-j.js","_app/immutable/chunks/BhydReTo.js"];
export const stylesheets = [];
export const fonts = [];

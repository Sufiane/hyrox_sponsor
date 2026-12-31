import * as server from '../entries/pages/auctions/_auctionId_/_page.server.ts.js';

export const index = 14;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/auctions/_auctionId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/auctions/[auctionId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/14.CCEAHtK9.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/BEyXFIaj.js","_app/immutable/chunks/B2HB5Fx7.js","_app/immutable/chunks/Wjf3Ne7h.js","_app/immutable/chunks/2I7RzDez.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/GyeYIL7p.js","_app/immutable/chunks/tDAd1vIX.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/CHplGk8x.js","_app/immutable/chunks/BtvStPFD.js","_app/immutable/chunks/BUL9CJHA.js","_app/immutable/chunks/CEpd7uDS.js","_app/immutable/chunks/Dsobb--Z.js","_app/immutable/chunks/CPnUBMbK.js","_app/immutable/chunks/BcYdjXMs.js","_app/immutable/chunks/MgOnZUPE.js"];
export const stylesheets = [];
export const fonts = [];

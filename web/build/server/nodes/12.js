import * as server from '../entries/pages/auctions/_auctionId_/_page.server.ts.js';

export const index = 12;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/auctions/_auctionId_/_page.svelte.js')).default;
export { server };
export const server_id = "src/routes/auctions/[auctionId]/+page.server.ts";
export const imports = ["_app/immutable/nodes/12.BU4Pdz9I.js","_app/immutable/chunks/Busi6G1T.js","_app/immutable/chunks/BhydReTo.js","_app/immutable/chunks/B2HB5Fx7.js","_app/immutable/chunks/Wjf3Ne7h.js","_app/immutable/chunks/2I7RzDez.js","_app/immutable/chunks/4EWoqrIr.js","_app/immutable/chunks/C12oCEEH.js","_app/immutable/chunks/tDAd1vIX.js","_app/immutable/chunks/DQfWXtKo.js","_app/immutable/chunks/L1uHfHnh.js","_app/immutable/chunks/B9qcXb9e.js","_app/immutable/chunks/Cg53ba61.js","_app/immutable/chunks/CEpd7uDS.js","_app/immutable/chunks/BcYdjXMs.js"];
export const stylesheets = [];
export const fonts = [];

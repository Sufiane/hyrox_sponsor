import { create_server } from './index.js';
const manifest = (() => {
function __memo(fn) {
	let value;
	return () => value ??= (value = fn());
}

return {
	app_dir: "_app",
	app_path: "_app",
	assets: new Set([".gitkeep","models/LICENSE.md","models/athlete-body.glb"]),
	mime_types: {".md":"text/markdown",".glb":"model/gltf-binary"},
	client: {start:"_app/immutable/entry/start.Cq2_CecX.js",app:"_app/immutable/entry/app.BX5ne3LY.js",imports:["_app/immutable/entry/start.Cq2_CecX.js","_app/immutable/entry/payload.DSmR2FwN.js","_app/immutable/chunks/BaNbYf_w.js","_app/immutable/chunks/B1PZhSYs.js","_app/immutable/chunks/DH90cbTx.js","_app/immutable/chunks/Cq5Wk0nm.js","_app/immutable/chunks/DCIg95qC.js","_app/immutable/chunks/DYrviY11.js","_app/immutable/entry/app.BX5ne3LY.js"],stylesheets:[],fonts:[],uses_env_dynamic_public:false},
	
	nodes: [
		__memo(() => import('./nodes/0.js')),
		__memo(() => import('./nodes/1.js')),
		__memo(() => import('./nodes/2.js')),
		__memo(() => import('./nodes/3.js')),
		__memo(() => import('./nodes/4.js')),
		__memo(() => import('./nodes/5.js')),
		__memo(() => import('./nodes/6.js')),
		__memo(() => import('./nodes/7.js')),
		__memo(() => import('./nodes/8.js')),
		__memo(() => import('./nodes/9.js')),
		__memo(() => import('./nodes/10.js')),
		__memo(() => import('./nodes/11.js')),
		__memo(() => import('./nodes/12.js')),
		__memo(() => import('./nodes/13.js')),
		__memo(() => import('./nodes/14.js')),
		__memo(() => import('./nodes/15.js')),
		__memo(() => import('./nodes/16.js')),
		__memo(() => import('./nodes/17.js')),
		__memo(() => import('./nodes/18.js')),
		__memo(() => import('./nodes/19.js')),
		__memo(() => import('./nodes/20.js')),
		__memo(() => import('./nodes/21.js')),
		__memo(() => import('./nodes/22.js')),
		__memo(() => import('./nodes/23.js')),
		__memo(() => import('./nodes/24.js')),
		__memo(() => import('./nodes/25.js')),
		__memo(() => import('./nodes/26.js')),
		__memo(() => import('./nodes/27.js')),
		__memo(() => import('./nodes/28.js')),
		__memo(() => import('./nodes/29.js')),
		__memo(() => import('./nodes/30.js')),
		__memo(() => import('./nodes/31.js')),
		__memo(() => import('./nodes/32.js')),
		__memo(() => import('./nodes/33.js'))
	],
	remotes: {
		
	},
	routes: [
		{
			id: "/",
			pattern: /^\/$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 3 },
			endpoint: null
		},
		{
			id: "/account/entries",
			pattern: /^\/account\/entries\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 4 },
			endpoint: null
		},
		{
			id: "/account/entries/new",
			pattern: /^\/account\/entries\/new\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 6 },
			endpoint: null
		},
		{
			id: "/account/entries/[raceEntryId]",
			pattern: /^\/account\/entries\/([^/]+?)\/?$/,
			params: [{"name":"raceEntryId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 5 },
			endpoint: null
		},
		{
			id: "/account/floor-prices",
			pattern: /^\/account\/floor-prices\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 7 },
			endpoint: null
		},
		{
			id: "/account/payouts",
			pattern: /^\/account\/payouts\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 8 },
			endpoint: null
		},
		{
			id: "/account/profile",
			pattern: /^\/account\/profile\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 9 },
			endpoint: null
		},
		{
			id: "/account/proofs",
			pattern: /^\/account\/proofs\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 10 },
			endpoint: null
		},
		{
			id: "/athletes",
			pattern: /^\/athletes\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 11 },
			endpoint: null
		},
		{
			id: "/athletes/[athleteId]",
			pattern: /^\/athletes\/([^/]+?)\/?$/,
			params: [{"name":"athleteId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 12 },
			endpoint: null
		},
		{
			id: "/auctions",
			pattern: /^\/auctions\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 13 },
			endpoint: null
		},
		{
			id: "/auctions/[auctionId]",
			pattern: /^\/auctions\/([^/]+?)\/?$/,
			params: [{"name":"auctionId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 14 },
			endpoint: null
		},
		{
			id: "/bidder/bids",
			pattern: /^\/bidder\/bids\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 15 },
			endpoint: null
		},
		{
			id: "/bidder/bids/[auctionId]",
			pattern: /^\/bidder\/bids\/([^/]+?)\/?$/,
			params: [{"name":"auctionId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 16 },
			endpoint: null
		},
		{
			id: "/bidder/recover",
			pattern: /^\/bidder\/recover\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 17 },
			endpoint: null
		},
		{
			id: "/dev/body-zones",
			pattern: /^\/dev\/body-zones\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 18 },
			endpoint: null
		},
		{
			id: "/dev/card",
			pattern: /^\/dev\/card\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 19 },
			endpoint: null
		},
		{
			id: "/health",
			pattern: /^\/health\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/health/_server.ts.js'))
		},
		{
			id: "/login",
			pattern: /^\/login\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 20 },
			endpoint: null
		},
		{
			id: "/pay/[token]",
			pattern: /^\/pay\/([^/]+?)\/?$/,
			params: [{"name":"token","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 21 },
			endpoint: null
		},
		{
			id: "/privacy",
			pattern: /^\/privacy\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 22 },
			endpoint: null
		},
		{
			id: "/results",
			pattern: /^\/results\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 23 },
			endpoint: null
		},
		{
			id: "/results/submit/[raceEntryId]",
			pattern: /^\/results\/submit\/([^/]+?)\/?$/,
			params: [{"name":"raceEntryId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 25 },
			endpoint: null
		},
		{
			id: "/results/[raceId]",
			pattern: /^\/results\/([^/]+?)\/?$/,
			params: [{"name":"raceId","optional":false,"rest":false,"chained":false}],
			page: { layouts: [0,], errors: [1,], leaf: 24 },
			endpoint: null
		},
		{
			id: "/session/login",
			pattern: /^\/session\/login\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/login/_server.ts.js'))
		},
		{
			id: "/session/logout",
			pattern: /^\/session\/logout\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/logout/_server.ts.js'))
		},
		{
			id: "/session/refresh",
			pattern: /^\/session\/refresh\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/refresh/_server.ts.js'))
		},
		{
			id: "/session/resend-verification",
			pattern: /^\/session\/resend-verification\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/resend-verification/_server.ts.js'))
		},
		{
			id: "/session/signup",
			pattern: /^\/session\/signup\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/signup/_server.ts.js'))
		},
		{
			id: "/session/verify-email",
			pattern: /^\/session\/verify-email\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/session/verify-email/_server.ts.js'))
		},
		{
			id: "/signup",
			pattern: /^\/signup\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 26 },
			endpoint: null
		},
		{
			id: "/staff/bibs",
			pattern: /^\/staff\/bibs\/?$/,
			params: [],
			page: { layouts: [0,2,], errors: [1,,], leaf: 27 },
			endpoint: null
		},
		{
			id: "/staff/blocked-payouts",
			pattern: /^\/staff\/blocked-payouts\/?$/,
			params: [],
			page: { layouts: [0,2,], errors: [1,,], leaf: 28 },
			endpoint: null
		},
		{
			id: "/staff/login",
			pattern: /^\/staff\/login\/?$/,
			params: [],
			page: { layouts: [0,2,], errors: [1,,], leaf: 29 },
			endpoint: null
		},
		{
			id: "/staff/proofs",
			pattern: /^\/staff\/proofs\/?$/,
			params: [],
			page: { layouts: [0,2,], errors: [1,,], leaf: 30 },
			endpoint: null
		},
		{
			id: "/staff/results",
			pattern: /^\/staff\/results\/?$/,
			params: [],
			page: { layouts: [0,2,], errors: [1,,], leaf: 31 },
			endpoint: null
		},
		{
			id: "/staff/session/login",
			pattern: /^\/staff\/session\/login\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/staff/session/login/_server.ts.js'))
		},
		{
			id: "/staff/session/logout",
			pattern: /^\/staff\/session\/logout\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/staff/session/logout/_server.ts.js'))
		},
		{
			id: "/staff/session/refresh",
			pattern: /^\/staff\/session\/refresh\/?$/,
			params: [],
			page: null,
			endpoint: __memo(() => import('./entries/endpoints/staff/session/refresh/_server.ts.js'))
		},
		{
			id: "/terms",
			pattern: /^\/terms\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 32 },
			endpoint: null
		},
		{
			id: "/verify-email",
			pattern: /^\/verify-email\/?$/,
			params: [],
			page: { layouts: [0,], errors: [1,], leaf: 33 },
			endpoint: null
		}
	],
	prerendered_routes: new Set([]),
	matchers: async () => {
		return {};
	},
	server_assets: {}
}
})();
export const server = create_server(manifest);
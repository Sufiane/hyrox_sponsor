import { a as ensure_array_like, f as attr, g as escape_html, i as derived, r as bind_props, t as attr_class } from "./server2.js";
import { t as BODY_ZONES } from "./body-zone.js";
import { t as BODY_ZONE_LABELS } from "./body-zone-labels.js";
//#region ../shared/src/body-map-geometry.ts
var VIEW_BOX = "0 0 200 480";
var SILHOUETTE_PATH = [
	"M100 12 L118 18 L124 36 L118 54 L100 60 L82 54 L76 36 L82 18 Z",
	"M90 58 L110 58 L110 76 L90 76 Z",
	"M58 74 L142 74 L142 284 L58 284 Z",
	"M20 80 L58 80 L58 206 L20 206 Z",
	"M142 80 L180 80 L180 206 L142 206 Z",
	"M60 280 L99 280 L97 470 L62 470 Z",
	"M101 280 L140 280 L138 470 L103 470 Z"
].join(" ");
var VIEWER_LEFT_ARM_HIT = "M18 80 L61 80 L61 206 L18 206 Z";
var VIEWER_RIGHT_ARM_HIT = "M139 80 L182 80 L182 206 L139 206 Z";
var VIEWER_LEFT_PEC_HIT = "M62 80 L99.5 80 L99.5 142 L62 142 Z";
var VIEWER_RIGHT_PEC_HIT = "M100.5 80 L138 80 L138 142 L100.5 142 Z";
var VIEWER_LEFT_THIGH_HIT = "M60 286 L99.5 286 L99.5 382 L60 382 Z";
var VIEWER_RIGHT_THIGH_HIT = "M100.5 286 L140 286 L140 382 L100.5 382 Z";
var VIEWER_LEFT_ARM_PATH = "M24 86 L56 86 L56 200 L24 200 Z";
var VIEWER_RIGHT_ARM_PATH = "M144 86 L176 86 L176 200 L144 200 Z";
var VIEWER_LEFT_THIGH_PATH = "M64 290 L97 290 L97 376 L64 376 Z";
var VIEWER_RIGHT_THIGH_PATH = "M103 290 L136 290 L136 376 L103 376 Z";
var VIEWER_LEFT_ARM_ANCHOR = {
	x: 40,
	y: 143
};
var VIEWER_RIGHT_ARM_ANCHOR = {
	x: 160,
	y: 143
};
var VIEWER_LEFT_THIGH_ANCHOR = {
	x: 80.5,
	y: 333
};
var VIEWER_RIGHT_THIGH_ANCHOR = {
	x: 119.5,
	y: 333
};
var BODY_MAP_VIEWS = [{
	id: "front",
	label: "Front view",
	viewBox: VIEW_BOX,
	silhouettePath: SILHOUETTE_PATH,
	regions: [
		{
			zone: "RIGHT_ARM",
			id: "front-right-arm",
			pathData: VIEWER_LEFT_ARM_PATH,
			anchor: VIEWER_LEFT_ARM_ANCHOR,
			hitPathData: VIEWER_LEFT_ARM_HIT
		},
		{
			zone: "RIGHT_PEC",
			id: "front-right-pec",
			pathData: "M62 86 L98 86 L98 136 L62 136 Z",
			anchor: {
				x: 80,
				y: 111
			},
			hitPathData: VIEWER_LEFT_PEC_HIT
		},
		{
			zone: "LEFT_PEC",
			id: "front-left-pec",
			pathData: "M102 86 L138 86 L138 136 L102 136 Z",
			anchor: {
				x: 120,
				y: 111
			},
			hitPathData: VIEWER_RIGHT_PEC_HIT
		},
		{
			zone: "LEFT_ARM",
			id: "front-left-arm",
			pathData: VIEWER_RIGHT_ARM_PATH,
			anchor: VIEWER_RIGHT_ARM_ANCHOR,
			hitPathData: VIEWER_RIGHT_ARM_HIT
		},
		{
			zone: "RIGHT_THIGH",
			id: "front-right-thigh",
			pathData: VIEWER_LEFT_THIGH_PATH,
			anchor: VIEWER_LEFT_THIGH_ANCHOR,
			hitPathData: VIEWER_LEFT_THIGH_HIT
		},
		{
			zone: "LEFT_THIGH",
			id: "front-left-thigh",
			pathData: VIEWER_RIGHT_THIGH_PATH,
			anchor: VIEWER_RIGHT_THIGH_ANCHOR,
			hitPathData: VIEWER_RIGHT_THIGH_HIT
		}
	]
}, {
	id: "back",
	label: "Back view",
	viewBox: VIEW_BOX,
	silhouettePath: SILHOUETTE_PATH,
	regions: [
		{
			zone: "LEFT_ARM",
			id: "back-left-arm",
			pathData: VIEWER_LEFT_ARM_PATH,
			anchor: VIEWER_LEFT_ARM_ANCHOR,
			hitPathData: VIEWER_LEFT_ARM_HIT
		},
		{
			zone: "UPPER_BACK",
			id: "back-upper-back",
			pathData: "M62 86 L138 86 L138 158 L62 158 Z",
			anchor: {
				x: 100,
				y: 122
			}
		},
		{
			zone: "RIGHT_ARM",
			id: "back-right-arm",
			pathData: VIEWER_RIGHT_ARM_PATH,
			anchor: VIEWER_RIGHT_ARM_ANCHOR,
			hitPathData: VIEWER_RIGHT_ARM_HIT
		},
		{
			zone: "LOWER_BACK",
			id: "back-lower-back",
			pathData: "M62 164 L138 164 L138 220 L62 220 Z",
			anchor: {
				x: 100,
				y: 192
			}
		},
		{
			zone: "ASS",
			id: "back-ass",
			pathData: "M62 226 L138 226 L138 284 L62 284 Z",
			anchor: {
				x: 100,
				y: 255
			}
		},
		{
			zone: "LEFT_THIGH",
			id: "back-left-thigh",
			pathData: VIEWER_LEFT_THIGH_PATH,
			anchor: VIEWER_LEFT_THIGH_ANCHOR,
			hitPathData: VIEWER_LEFT_THIGH_HIT
		},
		{
			zone: "RIGHT_THIGH",
			id: "back-right-thigh",
			pathData: VIEWER_RIGHT_THIGH_PATH,
			anchor: VIEWER_RIGHT_THIGH_ANCHOR,
			hitPathData: VIEWER_RIGHT_THIGH_HIT
		}
	]
}];
//#endregion
//#region src/lib/body-zones/BodyZoneSvgFallback.svelte
function BodyZoneSvgFallback($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const HELD_FILL = "#b45309";
		let { zones, view, selected, onselect } = $$props;
		const activeView = derived(() => BODY_MAP_VIEWS.find((candidate) => candidate.id === view) ?? BODY_MAP_VIEWS[0]);
		function entryFor(zone) {
			return zones.find((candidate) => candidate.zone === zone);
		}
		function fillFor(zone) {
			if (selected === zone) return "#d9f99d";
			const availability = entryFor(zone)?.availability;
			if (availability === "sponsored") return "#a3e635";
			return availability === "held" ? HELD_FILL : "#334155";
		}
		$$renderer.push(`<svg class="mx-auto h-full max-h-full w-auto max-w-full"${attr("viewBox", activeView().viewBox)} aria-hidden="true" focusable="false" data-testid="body-zone-svg"><path${attr("d", activeView().silhouettePath)} fill="#273344" stroke="#475569" stroke-width="1"></path><!--[-->`);
		const each_array = ensure_array_like(activeView().regions);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let region = each_array[$$index];
			$$renderer.push(`<path${attr("d", region.pathData)}${attr("fill", fillFor(region.zone))} stroke="#0b0f14" stroke-width="1.5" role="presentation"></path>`);
		}
		$$renderer.push(`<!--]--></svg>`);
	});
}
//#endregion
//#region src/lib/body-zones/zone-data.ts
var ZONE_VIEW = {
	LEFT_PEC: "front",
	RIGHT_PEC: "front",
	LEFT_ARM: "front",
	RIGHT_ARM: "front",
	LEFT_THIGH: "front",
	RIGHT_THIGH: "front",
	UPPER_BACK: "back",
	LOWER_BACK: "back",
	ASS: "back"
};
var AVAILABLE_SPOTLIGHT_ZONES = BODY_ZONES.map((zone) => ({
	zone,
	availability: "available",
	sponsorName: null
}));
function zoneStatusText(entry) {
	if (entry.availability === "sponsored") return entry.sponsorName == null ? "Sponsored" : `Sponsored by ${entry.sponsorName}`;
	if (entry.availability === "held") return "Leading bid held";
	return "Available";
}
function zoneAccessibleName(entry) {
	return `${BODY_ZONE_LABELS[entry.zone]}, ${ZONE_VIEW[entry.zone]}, ${zoneStatusText(entry)}`;
}
function normalizeZones(zones) {
	return BODY_ZONES.map((zone) => {
		return zones.find((candidate) => candidate.zone === zone) ?? {
			zone,
			availability: "available",
			sponsorName: null
		};
	});
}
function spotlightZonesFromProfile(zones) {
	return zones.map((entry) => ({
		zone: entry.zone,
		availability: entry.state,
		sponsorName: null
	}));
}
//#endregion
//#region src/lib/body-zones/BodyZoneSpotlight.svelte
function BodyZoneSpotlight($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { zones = AVAILABLE_SPOTLIGHT_ZONES, modelUrl = "/models/athlete-body.glb", selected = null, onselect } = $$props;
		let phase = "svg";
		let hovered = null;
		let view = "front";
		const entries = derived(() => normalizeZones(zones));
		const selectedEntry = derived(() => entries().find((entry) => entry.zone === selected) ?? null);
		const showCanvas = derived(() => false);
		function select(zone) {
			selected = zone;
			onselect?.(zone);
		}
		function toggleZone(zone) {
			const next = selected === zone ? null : zone;
			select(next);
			if (next != null) view = ZONE_VIEW[next];
		}
		function entryFor(zone) {
			return entries().find((entry) => entry.zone === zone) ?? {
				zone,
				availability: "available",
				sponsorName: null
			};
		}
		$$renderer.push(`<div class="flex flex-col items-center gap-4" data-testid="body-zone-spotlight"${attr("data-phase", phase)}><div${attr_class("relative aspect-[4/5] w-full max-w-[340px] overflow-hidden bg-pitch", void 0, { "cursor-grab": false })}>`);
		if (showCanvas()) {
			$$renderer.push(`<!--[0--><div class="absolute inset-0" data-testid="body-zone-canvas"></div> <div class="pointer-events-none absolute inset-0 overflow-hidden"></div> `);
			$$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->`);
		} else {
			$$renderer.push("<!--[-1-->");
			BodyZoneSvgFallback($$renderer, {
				zones: entries(),
				view,
				selected,
				onselect: toggleZone
			});
		}
		$$renderer.push(`<!--]--></div> <div class="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Body view"><button type="button"${attr_class(`px-2.5 py-1 text-xs font-bold focus-visible:ring-2 focus-visible:ring-volt focus-visible:ring-offset-2 focus-visible:ring-offset-pitch focus-visible:outline-none ${view === "front" ? "bg-volt text-pitch" : "bg-carbon text-white"}`)}${attr("aria-pressed", view === "front")}>Front</button> <button type="button"${attr_class(`px-2.5 py-1 text-xs font-bold focus-visible:ring-2 focus-visible:ring-volt focus-visible:ring-offset-2 focus-visible:ring-offset-pitch focus-visible:outline-none ${view === "back" ? "bg-volt text-pitch" : "bg-carbon text-white"}`)}${attr("aria-pressed", view === "back")}>Back</button> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <ul class="flex flex-wrap justify-center gap-1.5" aria-label="Sponsorable body zones"><!--[-->`);
		const each_array = ensure_array_like(BODY_ZONES);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let zone = each_array[$$index];
			const entry = entryFor(zone);
			$$renderer.push(`<li><button type="button"${attr_class(`px-2.5 py-1 text-xs font-bold focus-visible:ring-2 focus-visible:ring-volt focus-visible:ring-offset-2 focus-visible:ring-offset-pitch focus-visible:outline-none ${selected === zone ? "bg-volt text-pitch" : hovered === zone ? "bg-white text-pitch" : entry.availability === "sponsored" ? "bg-volt/80 text-pitch" : entry.availability === "held" ? "bg-amber-600 text-white" : "bg-carbon text-white"}`)}${attr("aria-pressed", selected === zone)}${attr("aria-label", zoneAccessibleName(entry))}>${escape_html(BODY_ZONE_LABELS[zone])}</button></li>`);
		}
		$$renderer.push(`<!--]--></ul> <p class="min-h-4 text-center text-xs font-bold text-volt" role="status" aria-live="polite">`);
		if (selectedEntry() != null) $$renderer.push(`<!--[0-->${escape_html(BODY_ZONE_LABELS[selectedEntry().zone])}: ${escape_html(zoneStatusText(selectedEntry()))}`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></p></div>`);
		bind_props($$props, { selected });
	});
}
//#endregion
export { AVAILABLE_SPOTLIGHT_ZONES as n, spotlightZonesFromProfile as r, BodyZoneSpotlight as t };

//# sourceMappingURL=BodyZoneSpotlight.js.map
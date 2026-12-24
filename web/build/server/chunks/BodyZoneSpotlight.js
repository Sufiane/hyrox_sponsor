import { a as ensure_array_like, d as attr, i as derived, m as escape_html, t as attr_class } from "./server2.js";
import { t as BODY_ZONE_LABELS } from "./body-zone-labels.js";
import { t as BODY_MAP_VIEWS } from "./body-map-geometry.js";
//#region ../shared/src/body-zone.ts
var BODY_ZONES = [
	"LEFT_PEC",
	"RIGHT_PEC",
	"UPPER_BACK",
	"LOWER_BACK",
	"LEFT_ARM",
	"RIGHT_ARM",
	"LEFT_THIGH",
	"RIGHT_THIGH",
	"ASS"
];
//#endregion
//#region src/lib/body-zones/BodyZoneSvgFallback.svelte
function BodyZoneSvgFallback($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { zones, view, selected, onselect } = $$props;
		const activeView = derived(() => BODY_MAP_VIEWS.find((candidate) => candidate.id === view) ?? BODY_MAP_VIEWS[0]);
		function entryFor(zone) {
			return zones.find((candidate) => candidate.zone === zone);
		}
		function fillFor(zone) {
			if (selected === zone) return "#d9f99d";
			return entryFor(zone)?.availability === "sponsored" ? "#a3e635" : "#334155";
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
//#endregion
//#region src/lib/body-zones/BodyZoneSpotlight.svelte
function BodyZoneSpotlight($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { zones = AVAILABLE_SPOTLIGHT_ZONES, modelUrl = "/models/athlete-body.glb" } = $$props;
		let phase = "svg";
		let selected = null;
		let hovered = null;
		let view = "front";
		const entries = derived(() => normalizeZones(zones));
		const selectedEntry = derived(() => entries().find((entry) => entry.zone === selected) ?? null);
		const showCanvas = derived(() => false);
		function toggleZone(zone) {
			selected = selected === zone ? null : zone;
			if (selected != null) view = ZONE_VIEW[selected];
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
			$$renderer.push(`<li><button type="button"${attr_class(`px-2.5 py-1 text-xs font-bold focus-visible:ring-2 focus-visible:ring-volt focus-visible:ring-offset-2 focus-visible:ring-offset-pitch focus-visible:outline-none ${selected === zone ? "bg-volt text-pitch" : hovered === zone ? "bg-white text-pitch" : entry.availability === "sponsored" ? "bg-volt/80 text-pitch" : "bg-carbon text-white"}`)}${attr("aria-pressed", selected === zone)}${attr("aria-label", zoneAccessibleName(entry))}>${escape_html(BODY_ZONE_LABELS[zone])}</button></li>`);
		}
		$$renderer.push(`<!--]--></ul> <p class="min-h-4 text-center text-xs font-bold text-volt" role="status" aria-live="polite">`);
		if (selectedEntry() != null) $$renderer.push(`<!--[0-->${escape_html(BODY_ZONE_LABELS[selectedEntry().zone])}: ${escape_html(zoneStatusText(selectedEntry()))}`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></p></div>`);
	});
}
//#endregion
export { BodyZoneSpotlight as t };

//# sourceMappingURL=BodyZoneSpotlight.js.map
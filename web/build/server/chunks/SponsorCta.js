import { a as ensure_array_like, d as attr, h as escape_html, i as derived } from "./server2.js";
import { t as formatRaceDate } from "./format-race-date.js";
import { t as BODY_ZONE_LABELS } from "./body-zone-labels.js";
import { n as AVAILABLE_SPOTLIGHT_ZONES, r as spotlightZonesFromProfile, t as BodyZoneSpotlight } from "./BodyZoneSpotlight.js";
//#region src/lib/athletes/SponsorCta.svelte
function SponsorCta($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const STEPS = [
			"Athletes list body-zone space for an upcoming race",
			"Sponsors bid in a timed auction for one zone",
			"Payment is held in escrow until staff accept race proof"
		];
		let { displayName, upcoming } = $$props;
		let selectedRaceId = null;
		let selectedZone = null;
		const sorted = derived(() => [...upcoming].sort((first, second) => first.date.localeCompare(second.date)));
		const selectedRace = derived(() => sorted().find((race) => race.raceId === selectedRaceId) ?? sorted()[0] ?? null);
		const isNextRace = derived(() => selectedRace() != null && selectedRace().raceId === sorted()[0]?.raceId);
		const spotlightZones = derived(() => selectedRace() == null ? [...AVAILABLE_SPOTLIGHT_ZONES] : spotlightZonesFromProfile(selectedRace().zones));
		const selectedZoneEntry = derived(() => selectedZone == null ? null : selectedRace()?.zones.find((entry) => entry.zone === selectedZone) ?? null);
		const auctionId = derived(() => selectedZoneEntry()?.auctionId ?? null);
		const ctaHref = derived(() => {
			if (auctionId() != null) return `/auctions/${encodeURIComponent(auctionId())}`;
			if (selectedRace() == null) return "/results";
			return `/results/${encodeURIComponent(selectedRace().raceId)}?division=${encodeURIComponent(selectedRace().division)}`;
		});
		const ctaLabel = derived(() => {
			if (auctionId() != null && selectedZoneEntry() != null) {
				const zoneLabel = BODY_ZONE_LABELS[selectedZoneEntry().zone];
				return selectedZoneEntry().state === "sponsored" ? `See final price for ${zoneLabel}` : `View auction for ${zoneLabel}`;
			}
			if (selectedRace() == null) return "Browse all races";
			return `See ${selectedRace().raceName}${isNextRace() ? " — next race" : ""}`;
		});
		let $$settled = true;
		let $$inner_renderer;
		function $$render_inner($$renderer) {
			$$renderer.push(`<section aria-labelledby="sponsor-heading" class="bg-volt p-5 text-pitch sm:p-8"><div class="grid items-center gap-6 md:grid-cols-2"><div class="flex flex-col gap-4"><h2 id="sponsor-heading" class="text-3xl leading-none font-black tracking-tight uppercase sm:text-4xl">Sponsor ${escape_html(displayName)}</h2> <ol class="flex flex-col gap-2 text-sm font-medium"><!--[-->`);
			const each_array = ensure_array_like(STEPS);
			for (let index = 0, $$length = each_array.length; index < $$length; index++) {
				let step = each_array[index];
				$$renderer.push(`<li class="flex items-baseline gap-2"><span class="bg-pitch px-1.5 py-0.5 text-xs font-black text-volt">${escape_html(index + 1)}</span> <span>${escape_html(step)}</span></li>`);
			}
			$$renderer.push(`<!--]--></ol> <div class="flex flex-wrap items-center gap-4"><a${attr("href", ctaHref())} class="bg-pitch px-5 py-3 text-sm font-bold text-volt focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-volt focus-visible:outline-none">${escape_html(ctaLabel())}</a> `);
			if (selectedRace() != null) $$renderer.push(`<!--[0--><a class="text-sm font-bold underline underline-offset-4" href="/results">All races</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div></div> <div class="bg-pitch p-4 sm:p-5">`);
			if (sorted().length > 1) {
				$$renderer.push(`<!--[0--><div role="group" aria-labelledby="race-switcher-label" class="mb-4 flex flex-col gap-2"><span id="race-switcher-label" class="text-xs font-bold tracking-wide text-white/80 uppercase">Race</span> <div class="flex flex-wrap gap-2"><!--[-->`);
				const each_array_1 = ensure_array_like(sorted());
				for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
					let race = each_array_1[$$index_1];
					$$renderer.push(`<button type="button"${attr("aria-pressed", race.raceId === selectedRace()?.raceId)} class="flex min-h-11 flex-col items-start border border-white/40 px-3 py-1.5 text-left text-xs font-bold text-white focus-visible:ring-2 focus-visible:ring-volt focus-visible:outline-none aria-pressed:border-volt aria-pressed:bg-volt aria-pressed:text-pitch"><span>${escape_html(race.raceName)}</span> <span class="font-medium">${escape_html(formatRaceDate(race.date, race.timezone))}</span></button>`);
				}
				$$renderer.push(`<!--]--></div></div>`);
			} else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> `);
			BodyZoneSpotlight($$renderer, {
				zones: spotlightZones(),
				get selected() {
					return selectedZone;
				},
				set selected($$value) {
					selectedZone = $$value;
					$$settled = false;
				}
			});
			$$renderer.push(`<!----> <p class="mt-3 text-center text-xs text-white/80">Nine body zones sponsors bid on, per race. Tap a zone or drag to turn. Each zone shows available, leading bid
        held or sponsored.</p></div></div></section>`);
		}
		do {
			$$settled = true;
			$$inner_renderer = $$renderer.copy();
			$$render_inner($$inner_renderer);
		} while (!$$settled);
		$$renderer.subsume($$inner_renderer);
	});
}
//#endregion
export { SponsorCta as t };

//# sourceMappingURL=SponsorCta.js.map
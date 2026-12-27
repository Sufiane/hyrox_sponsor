import "../../../../chunks/server2.js";
import { t as BODY_ZONES } from "../../../../chunks/body-zone.js";
import "../../../../chunks/SponsorCta.js";
//#region src/lib/athletes/profile-fixtures.ts
function fixtureZones(overrides = {}, auctionIds = {}) {
	return BODY_ZONES.map((zone) => ({
		zone,
		state: overrides[zone] ?? "available",
		auctionId: auctionIds[zone] ?? null
	}));
}
function fixtureEntry(overrides = {}) {
	return {
		raceId: "race-1",
		raceName: "Hyrox Berlin",
		location: "Berlin",
		date: "2999-01-01T09:00:00.000Z",
		timezone: "Europe/Berlin",
		division: "SINGLE_OPEN_MEN",
		result: null,
		zones: fixtureZones(),
		...overrides
	};
}
function fixtureProfile(overrides = {}) {
	return {
		displayName: "Sam K.",
		country: "ES",
		trust: {
			score: 65,
			band: "good"
		},
		lifetimeSponsorshipCents: 125e4,
		entriesTruncated: false,
		entries: [
			fixtureEntry({
				raceId: "race-paris",
				raceName: "Hyrox Paris",
				location: "Paris",
				date: "2999-03-14T09:00:00.000Z",
				timezone: "Europe/Paris",
				zones: fixtureZones({
					LEFT_PEC: "sponsored",
					RIGHT_ARM: "held"
				})
			}),
			fixtureEntry({
				raceId: "race-berlin",
				raceName: "Hyrox Berlin",
				date: "2999-01-18T09:00:00.000Z",
				zones: fixtureZones({
					UPPER_BACK: "sponsored",
					LEFT_THIGH: "sponsored",
					ASS: "held",
					LEFT_PEC: "held"
				})
			}),
			fixtureEntry({
				raceId: "race-chicago",
				raceName: "Hyrox Chicago",
				location: "Chicago",
				date: "2025-09-01T10:00:00.000Z",
				timezone: "America/Chicago",
				result: {
					finishTimeSeconds: 4321,
					verified: true
				},
				zones: null
			})
		],
		...overrides
	};
}
//#endregion
//#region src/routes/dev/body-zones/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		fixtureProfile().entries.filter((entry) => entry.zones != null);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
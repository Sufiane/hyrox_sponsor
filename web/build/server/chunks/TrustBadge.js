import { f as attr, g as escape_html, i as derived, l as stringify, n as attr_style, t as attr_class } from "./server2.js";
import { t as COUNTRY_CODES } from "./country.js";
//#region src/lib/account-profile/country-options.ts
var NAMES = new Intl.DisplayNames(["en"], { type: "region" });
function countryName(code) {
	try {
		return NAMES.of(code) ?? code;
	} catch {
		return code;
	}
}
function countryOptions() {
	return COUNTRY_CODES.map((code) => ({
		code,
		name: countryName(code)
	})).sort((left, right) => left.name.localeCompare(right.name, "en"));
}
//#endregion
//#region src/lib/trust/trust-labels.ts
var FACTOR_LABELS = {
	verified_entries: "Verified race entries",
	verified_results: "Verified race results",
	completed_sponsorships: "Completed sponsorships",
	active_strikes: "Active strikes"
};
var BAND_LABELS = {
	low: "Low trust",
	building: "Building trust",
	good: "Good standing",
	excellent: "Excellent standing"
};
function factorLabel(code) {
	return FACTOR_LABELS[code] ?? code;
}
function bandLabel(band) {
	return BAND_LABELS[band];
}
function signedPoints(points) {
	if (points > 0) return `+${points}`;
	return String(points);
}
//#endregion
//#region src/lib/trust/TrustBadge.svelte
function TrustBadge($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const BAND_CLASSES = {
			low: {
				text: "text-danger-ink",
				fill: "bg-danger",
				darkText: "text-danger-bg",
				darkFill: "bg-danger-bg"
			},
			building: {
				text: "text-alert-ink",
				fill: "bg-alert-strong",
				darkText: "text-alert-bg",
				darkFill: "bg-alert-bg"
			},
			good: {
				text: "text-success-ink",
				fill: "bg-success-strong",
				darkText: "text-volt",
				darkFill: "bg-volt"
			},
			excellent: {
				text: "text-success-ink",
				fill: "bg-volt-dark",
				darkText: "text-volt",
				darkFill: "bg-volt"
			}
		};
		let { score, band, theme = "light", compact = false } = $$props;
		const shown = derived(() => Math.min(Math.max(score, 0), 100));
		const label = derived(() => bandLabel(band));
		const classes = derived(() => BAND_CLASSES[band]);
		const isDark = derived(() => theme === "dark");
		$$renderer.push(`<div role="meter" aria-label="Trust score"${attr("aria-valuenow", shown())}${attr("aria-valuemin", 0)}${attr("aria-valuemax", 100)}${attr("aria-valuetext", `${stringify(shown())} out of 100, ${stringify(label())}`)} class="flex flex-col gap-2"><p class="flex items-baseline gap-2"><span${attr_class(`${compact ? "text-2xl sm:text-4xl" : "text-4xl"} font-semibold tabular-nums ${isDark() ? "text-white" : "text-ink"}`)}>${escape_html(shown())}</span> <span${attr_class(`text-sm ${isDark() ? "text-white/80" : "text-ink-soft"}`)}>/ 100</span> <span${attr_class(`text-sm font-medium ${stringify(isDark() ? classes().darkText : classes().text)}`, "svelte-1qfrp2p")}>${escape_html(label())}</span></p> <div${attr_class(`h-2 overflow-hidden rounded bg-line ${isDark() ? "bg-surface/15" : ""}`)} aria-hidden="true"><div${attr_class(`trust-fill h-full rounded ${stringify(isDark() ? classes().darkFill : classes().fill)}`, "svelte-1qfrp2p")}${attr_style("", { width: `${stringify(shown())}%` })}></div></div></div>`);
	});
}
//#endregion
export { countryName as a, signedPoints as i, bandLabel as n, countryOptions as o, factorLabel as r, TrustBadge as t };

//# sourceMappingURL=TrustBadge.js.map
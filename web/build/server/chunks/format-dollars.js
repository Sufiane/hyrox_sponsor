import { d as attr, h as escape_html } from "./server2.js";
import { n as countryFlag } from "./country.js";
import { a as countryName } from "./TrustBadge.js";
//#region src/lib/athletes/CountryFlag.svelte
function CountryFlag($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { country } = $$props;
		if (country != null) $$renderer.push(`<!--[0--><span class="inline-flex items-center gap-1 whitespace-nowrap"${attr("title", countryName(country))}><span aria-hidden="true">${escape_html(countryFlag(country))}</span> <span class="font-semibold tracking-wide">${escape_html(country)}</span></span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/athletes/format-dollars.ts
var CENTS_PER_DOLLAR = 100;
var FORMATTER = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	maximumFractionDigits: 0
});
function formatDollars(cents) {
	return FORMATTER.format(Math.floor(cents / CENTS_PER_DOLLAR));
}
function hasWholeDollars(cents) {
	return cents >= CENTS_PER_DOLLAR;
}
//#endregion
export { hasWholeDollars as n, CountryFlag as r, formatDollars as t };

//# sourceMappingURL=format-dollars.js.map
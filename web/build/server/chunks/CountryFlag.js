import { f as attr, g as escape_html } from "./server2.js";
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
export { CountryFlag as t };

//# sourceMappingURL=CountryFlag.js.map
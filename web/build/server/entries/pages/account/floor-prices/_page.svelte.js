import { t as errorCode } from "../../../../chunks/error-code.js";
import { f as attr, g as escape_html, i as derived, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { n as page } from "../../../../chunks/state.js";
import { T as PRIMARY_BUTTON_CLASS, v as INPUT_CLASS } from "../../../../chunks/ui-classes.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as authedResultSubmitApi } from "../../../../chunks/authed-results-api.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
import { t as BodyZoneSpotlight } from "../../../../chunks/BodyZoneSpotlight.js";
//#region src/lib/floor-price/floor-price-api.ts
var FloorPriceApiError = class extends Error {
	status;
	code;
	constructor(status, code) {
		super(code);
		this.status = status;
		this.code = code;
		this.name = "FloorPriceApiError";
	}
};
async function send(options, path, init) {
	const response = await (options.fetchImpl ?? fetch)(`${options.baseUrl}${path}`, init);
	if (!response.ok) throw new FloorPriceApiError(response.status, await errorCode(response));
	return response.json();
}
function createFloorPriceApi(options) {
	return {
		async getFloorPrices() {
			return (await send(options, "/zone-floor-prices", { method: "GET" })).prices;
		},
		async saveFloorPrice(zone, floorPriceCents) {
			return await send(options, `/zone-floor-prices/${zone}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ floorPriceCents })
			});
		}
	};
}
//#endregion
//#region ../shared/src/floor-price.ts
var PLATFORM_MINIMUM_FLOOR_PRICE_CENTS = 1e3;
var MAXIMUM_FLOOR_PRICE_CENTS = 1e7;
var MAX_DIGITS = 9;
var WHOLE_DOLLARS_PATTERN = /^\$?(\d+)$/;
function parseWholeDollarsToCents(text) {
	const match = WHOLE_DOLLARS_PATTERN.exec(text.trim());
	if (match == null || match[1].length > MAX_DIGITS) return null;
	return Number(match[1]) * 100;
}
function floorPriceError(cents) {
	if (cents % 100 !== 0) return "floor_price_not_whole_dollars";
	if (cents < 1e3) return "floor_price_below_minimum";
	if (cents > 1e7) return "floor_price_above_maximum";
	return null;
}
function formatCents(cents) {
	return `$${cents / 100}`;
}
//#endregion
//#region src/lib/floor-price/floor-price-state.ts
var MINIMUM_TEXT = formatCents(PLATFORM_MINIMUM_FLOOR_PRICE_CENTS);
var MAXIMUM_TEXT = formatCents(MAXIMUM_FLOOR_PRICE_CENTS);
var ERROR_COPY = {
	floor_price_below_minimum: `Minimum floor price is ${MINIMUM_TEXT}.`,
	floor_price_above_maximum: `Maximum floor price is ${MAXIMUM_TEXT}.`,
	floor_price_not_whole_dollars: "Use whole dollars only, no cents.",
	cents_invalid: "That amount is not valid.",
	validation_failed: "That amount is not valid.",
	not_authenticated: "Sign in to save floor prices.",
	invalid_amount: "Enter a whole dollar amount, like 25."
};
var FALLBACK_COPY = "Could not save the floor price. Try again.";
function draftError(text) {
	if (text.trim() === "") return null;
	const cents = parseWholeDollarsToCents(text);
	if (cents == null) return "invalid_amount";
	return floorPriceError(cents);
}
function isKnownErrorCode(code) {
	return Object.hasOwn(ERROR_COPY, code);
}
function errorCopy(code) {
	return isKnownErrorCode(code) ? ERROR_COPY[code] : FALLBACK_COPY;
}
//#endregion
//#region src/lib/floor-price/ZoneFloorPricePanel.svelte
function ZoneFloorPricePanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { selected, prices, onsave, disabled = false } = $$props;
		let drafts = {};
		let statusText = "";
		const label = derived(() => selected == null ? "" : `${BODY_ZONE_LABELS[selected]} floor price`);
		const savedEntry = derived(() => prices.find((price) => price.zone === selected));
		const savedDollars = derived(() => savedEntry() == null ? "" : String(savedEntry().floorPriceCents / 100));
		const draft = derived(() => selected == null ? "" : drafts[selected] ?? savedDollars());
		const localErrorCode = derived(() => draftError(draft()));
		const errorCode = derived(() => localErrorCode());
		const parsedCents = derived(() => parseWholeDollarsToCents(draft()));
		const canSave = derived(() => !disabled && localErrorCode() == null && parsedCents() != null && (savedEntry()?.isDefault === true || draft().trim() !== savedDollars()));
		const hint = `Whole dollars, minimum ${formatCents(PLATFORM_MINIMUM_FLOOR_PRICE_CENTS)}.`;
		$$renderer.push(`<div class="flex flex-col gap-2">`);
		if (selected == null) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">Choose a zone on the map.</p>`);
		else {
			$$renderer.push(`<!--[-1--><label for="floor-price-input" class="text-sm font-medium text-ink">${escape_html(label())}</label> <div class="flex items-center gap-2"><div class="relative flex-1"><span class="pointer-events-none absolute inset-y-0 left-2 flex items-center text-ink-soft">$</span> <input id="floor-price-input"${attr_class(`${INPUT_CLASS} w-full py-2 pr-2 pl-6 text-base disabled:opacity-60`)} type="text" inputmode="numeric" autocomplete="off"${attr("value", draft())}${attr("disabled", disabled, true)}${attr("aria-invalid", errorCode() == null ? void 0 : "true")}${attr("aria-describedby", errorCode() == null ? "floor-price-hint" : "floor-price-hint floor-price-error")}/></div> <button type="button"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", !canSave(), true)}>Save</button></div> <p id="floor-price-hint" class="text-xs text-ink-soft">${escape_html(hint)}</p> `);
			if (errorCode() != null) $$renderer.push(`<!--[0--><p id="floor-price-error" class="text-sm text-danger">${escape_html(errorCopy(errorCode()))}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->`);
		}
		$$renderer.push(`<!--]--> <p role="status" aria-live="polite" class="min-h-5 text-sm text-ink-soft">${escape_html(statusText)}</p></div>`);
	});
}
//#endregion
//#region src/routes/account/floor-prices/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let selected = null;
		let prices = [];
		derived(() => page.url.searchParams.get("entry"));
		authedResultSubmitApi();
		const api = createFloorPriceApi({
			baseUrl: "http://localhost:3000",
			fetchImpl: createAuthedFetch({ session })
		});
		async function savePrice(zone, floorPriceCents) {
			const saved = await api.saveFloorPrice(zone, floorPriceCents);
			prices = prices.some((price) => price.zone === zone) ? prices.map((price) => price.zone === zone ? saved : price) : [...prices, saved];
		}
		let $$settled = true;
		let $$inner_renderer;
		function $$render_inner($$renderer) {
			head("1gp4fdg", $$renderer, ($$renderer) => {
				$$renderer.title(($$renderer) => {
					$$renderer.push(`<title>Floor prices</title>`);
				});
			});
			AuthGate($$renderer, {
				session,
				goto,
				children: ($$renderer) => {
					$$renderer.push(`<div class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">`);
					PageHeader($$renderer, {
						eyebrow: "Your account",
						title: "Floor prices",
						subtitle: "Set the minimum bid for each body zone. Floors apply to new auctions only; auctions already scheduled keep their price."
					});
					$$renderer.push(`<!----> `);
					$$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--> <div class="flex flex-col gap-8 md:flex-row md:items-start"><section class="flex-1" aria-label="Choose a zone">`);
					BodyZoneSpotlight($$renderer, {
						get selected() {
							return selected;
						},
						set selected($$value) {
							selected = $$value;
							$$settled = false;
						}
					});
					$$renderer.push(`<!----></section> <section class="flex w-full flex-col gap-4 md:w-80" aria-label="Zone floor price">`);
					$$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--> `);
					ZoneFloorPricePanel($$renderer, {
						selected,
						prices,
						onsave: savePrice
					});
					$$renderer.push(`<!----></section></div></div>`);
				},
				$$slots: { default: true }
			});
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
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
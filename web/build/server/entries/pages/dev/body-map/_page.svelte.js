import { t as errorCode } from "../../../../chunks/error-code.js";
import { a as ensure_array_like, d as attr, f as clsx, i as derived, m as escape_html, r as bind_props, t as attr_class } from "../../../../chunks/server2.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, y as SELECTED_CHIP_CLASS } from "../../../../chunks/ui-classes.js";
import { t as LogoutButton } from "../../../../chunks/LogoutButton.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
import { n as regionsForZone, t as BODY_MAP_VIEWS } from "../../../../chunks/body-map-geometry.js";
//#region src/lib/body-map/body-map-state.ts
function isZoneInteractive(zone, options) {
	return options.disabled !== true && options.zoneStates?.[zone]?.disabled !== true;
}
function regionAccessibleName(zone, viewLabel, zoneState) {
	const base = `${BODY_ZONE_LABELS[zone]}, ${viewLabel.toLowerCase()}`;
	if (zoneState?.badge == null || zoneState.badge === "") return base;
	return `${base}, ${zoneState.badge}`;
}
function zoneCaption(zone) {
	if (regionsForZone(zone).length < 2) return null;
	return `${BODY_ZONE_LABELS[zone]} (front + back)`;
}
//#endregion
//#region src/lib/body-map/BodyMap.svelte
function BodyMap($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { selected = null, zoneStates = {}, disabled = false, onselect } = $$props;
		let focusedZone = null;
		const highlightedZone = derived(() => focusedZone);
		const selectedLabel = derived(() => selected == null ? "" : BODY_ZONE_LABELS[selected]);
		$$renderer.push(`<div class="flex flex-col items-center gap-4"><div class="flex w-full flex-col items-center justify-center gap-6 md:flex-row md:gap-10"><!--[-->`);
		const each_array = ensure_array_like(BODY_MAP_VIEWS);
		for (let $$index_1 = 0, $$length = each_array.length; $$index_1 < $$length; $$index_1++) {
			let view = each_array[$$index_1];
			$$renderer.push(`<svg class="h-auto w-full max-w-[220px] touch-manipulation"${attr("viewBox", view.viewBox)} role="group"${attr("aria-label", view.label)}><path class="silhouette svelte-1fj0qh1"${attr("d", view.silhouettePath)}></path><!--[-->`);
			const each_array_1 = ensure_array_like(view.regions);
			for (let $$index = 0, $$length = each_array_1.length; $$index < $$length; $$index++) {
				let region = each_array_1[$$index];
				const state = zoneStates[region.zone];
				const caption = zoneCaption(region.zone);
				const interactive = isZoneInteractive(region.zone, {
					disabled,
					zoneStates
				});
				$$renderer.push(`<g class="region svelte-1fj0qh1" role="button" tabindex="0"${attr("data-region-id", region.id)}${attr("data-zone", region.zone)}${attr("data-highlighted", highlightedZone() === region.zone)}${attr("data-selected", selected === region.zone)}${attr("data-disabled", !interactive)}${attr("aria-label", regionAccessibleName(region.zone, view.label, state))}${attr("aria-pressed", selected === region.zone)}${attr("aria-disabled", !interactive)}>`);
				if (caption != null) $$renderer.push(`<!--[0--><title>${escape_html(caption)}</title>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]-->`);
				if (region.hitPathData != null) $$renderer.push(`<!--[0--><path class="touch-target svelte-1fj0qh1"${attr("d", region.hitPathData)}></path>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--><path class="shape svelte-1fj0qh1"${attr("d", region.pathData)}></path>`);
				if (state?.badge) $$renderer.push(`<!--[0--><text class="badge svelte-1fj0qh1"${attr("x", region.anchor.x)}${attr("y", region.anchor.y)} aria-hidden="true">${escape_html(state.badge)}</text>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></g>`);
			}
			$$renderer.push(`<!--]--></svg>`);
		}
		$$renderer.push(`<!--]--></div> <p${attr_class(clsx(SELECTED_CHIP_CLASS), "svelte-1fj0qh1")} data-testid="selected-chip">${escape_html(selectedLabel())}</p> `);
		if (selected == null) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">Select a body zone</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <p class="sr-only" role="status" aria-live="polite">${escape_html(selected == null ? "" : `${selectedLabel()} selected`)}</p></div>`);
		bind_props($$props, { selected });
	});
}
//#endregion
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
function zoneStatesFromPrices(prices) {
	const states = {};
	for (const price of prices) {
		const text = formatCents(price.floorPriceCents);
		states[price.zone] = { badge: price.isDefault ? `${text} (min)` : text };
	}
	return states;
}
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
//#region src/routes/dev/body-map/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let selected = null;
		let prices = [];
		const api = createFloorPriceApi({
			baseUrl: "http://localhost:3000",
			fetchImpl: createAuthedFetch({ session })
		});
		const zoneStates = derived(() => zoneStatesFromPrices(prices));
		async function savePrice(zone, floorPriceCents) {
			const saved = await api.saveFloorPrice(zone, floorPriceCents);
			prices = prices.some((price) => price.zone === zone) ? prices.map((price) => price.zone === zone ? saved : price) : [...prices, saved];
		}
		let $$settled = true;
		let $$inner_renderer;
		function $$render_inner($$renderer) {
			AuthGate($$renderer, {
				session,
				goto,
				children: ($$renderer) => {
					$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-8 p-6 md:flex-row md:items-start"><section class="flex-1" aria-label="Body map">`);
					BodyMap($$renderer, {
						zoneStates: zoneStates(),
						get selected() {
							return selected;
						},
						set selected($$value) {
							selected = $$value;
							$$settled = false;
						}
					});
					$$renderer.push(`<!----></section> <section class="flex w-full flex-col gap-4 md:w-72"><h1 class="text-lg font-semibold text-ink">Zone floor price</h1> <div>`);
					LogoutButton($$renderer, { session });
					$$renderer.push(`<!----></div> `);
					$$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--> `);
					ZoneFloorPricePanel($$renderer, {
						selected,
						prices,
						onsave: savePrice
					});
					$$renderer.push(`<!----></section></main>`);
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
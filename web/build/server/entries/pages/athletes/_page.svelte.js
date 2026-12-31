import { a as ensure_array_like, f as attr, g as escape_html, h as run, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../chunks/server2.js";
import { t as onDestroy } from "../../../chunks/index-server.js";
import { n as goto } from "../../../chunks/navigation.js";
import { t as navigating } from "../../../chunks/state.js";
import { D as SECONDARY_BUTTON_CLASS, E as PRIMARY_BUTTON_ON_DARK_CLASS, O as SELECTED_CHIP_CLASS, T as PRIMARY_BUTTON_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, h as FOCUS_RING_ON_DARK_CLASS, i as BADGE_SUCCESS_CLASS, m as FOCUS_RING_CLASS, o as BANNER_DANGER_CLASS, t as BADGE_BASE_CLASS, u as CARD_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../chunks/ui-classes.js";
import { a as ATHLETE_SEARCH_TRUST_BANDS, n as ATHLETE_SEARCH_GENDERS, o as RACE_DIVISIONS, r as ATHLETE_SEARCH_RACE_WITHIN_DAYS, s as defaultDirFor } from "../../../chunks/athlete-search.js";
import { t as formatRaceDate } from "../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../chunks/division-label.js";
import { r as isCountryCode } from "../../../chunks/country.js";
import { a as countryName, n as bandLabel, o as countryOptions, t as TrustBadge } from "../../../chunks/TrustBadge.js";
import { t as CountryFlag } from "../../../chunks/CountryFlag.js";
import { n as hasActiveFilters, t as buildSearchHref } from "../../../chunks/athlete-search-url.js";
import { n as hasWholeDollars, t as formatDollars } from "../../../chunks/format-dollars.js";
//#region src/lib/athlete-search/FilterChips.svelte
function FilterChips($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const CHIP_LAYOUT = "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap";
		const SELECTED = `${SELECTED_CHIP_CLASS} ${CHIP_LAYOUT} ${FOCUS_RING_CLASS}`;
		const UNSELECTED = `${SECONDARY_BUTTON_CLASS} ${CHIP_LAYOUT} rounded-full! hover:bg-surface-muted`;
		const GENDER_LABELS = {
			men: "Men",
			women: "Women",
			mixed: "Mixed"
		};
		const WITHIN_OPTIONS = [{
			days: null,
			label: "Any time"
		}, ...ATHLETE_SEARCH_RACE_WITHIN_DAYS.map((days) => ({
			days,
			label: `Next ${days} days`
		}))];
		let { params, races = [] } = $$props;
		const raceName = derived(() => races.find((race) => race.id === params.raceId)?.name ?? "Race filter");
		$$renderer.push(`<nav aria-label="Filters" class="flex flex-col gap-2"><ul class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">`);
		if (params.country != null) {
			$$renderer.push(`<!--[0--><li class="shrink-0"><a${attr_class(clsx(SELECTED))}${attr("aria-label", `Remove country filter: ${countryName(params.country)}`)}${attr("href", buildSearchHref(params, { country: null }))}>Country: <span class="ml-1.5">`);
			CountryFlag($$renderer, { country: params.country });
			$$renderer.push(`<!----></span> <span aria-hidden="true" class="ml-2">×</span></a></li>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <li class="shrink-0"><a${attr_class(clsx(params.hasOpenAuctions ? SELECTED : UNSELECTED))}${attr("aria-current", params.hasOpenAuctions ? "true" : void 0)}${attr("href", buildSearchHref(params, { hasOpenAuctions: !params.hasOpenAuctions }))}>Open auctions</a></li> <!--[-->`);
		const each_array = ensure_array_like(ATHLETE_SEARCH_GENDERS);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let gender = each_array[$$index];
			const selected = params.gender === gender;
			$$renderer.push(`<li class="shrink-0"><a${attr_class(clsx(selected ? SELECTED : UNSELECTED))}${attr("aria-current", selected ? "true" : void 0)}${attr("href", buildSearchHref(params, { gender: selected ? null : gender }))}>${escape_html(GENDER_LABELS[gender])}</a></li>`);
		}
		$$renderer.push(`<!--]--> <!--[-->`);
		const each_array_1 = ensure_array_like(RACE_DIVISIONS);
		for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
			let division = each_array_1[$$index_1];
			const selected = params.division === division;
			$$renderer.push(`<li class="shrink-0"><a${attr_class(clsx(selected ? SELECTED : UNSELECTED))}${attr("aria-current", selected ? "true" : void 0)}${attr("href", buildSearchHref(params, { division: selected ? null : division }))}>${escape_html(divisionLabel(division))}</a></li>`);
		}
		$$renderer.push(`<!--]--> `);
		if (params.raceId != null) $$renderer.push(`<!--[0--><li class="shrink-0"><a${attr_class(clsx(SELECTED))} aria-label="Remove race filter"${attr("href", buildSearchHref(params, { raceId: null }))}>${escape_html(raceName())} <span aria-hidden="true" class="ml-2">×</span></a></li>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></ul> <ul class="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"><li class="shrink-0 text-sm text-ink-soft">Race within</li> <!--[-->`);
		const each_array_2 = ensure_array_like(WITHIN_OPTIONS);
		for (let $$index_2 = 0, $$length = each_array_2.length; $$index_2 < $$length; $$index_2++) {
			let option = each_array_2[$$index_2];
			const selected = params.raceWithinDays === option.days;
			$$renderer.push(`<li class="shrink-0"><a${attr_class(clsx(selected ? SELECTED : UNSELECTED))}${attr("aria-current", selected ? "true" : void 0)}${attr("href", buildSearchHref(params, { raceWithinDays: option.days }))}>${escape_html(option.label)}</a></li>`);
		}
		$$renderer.push(`<!--]--></ul> <ul class="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"><li class="shrink-0 text-sm text-ink-soft">Trust</li> <!--[-->`);
		const each_array_3 = ensure_array_like(ATHLETE_SEARCH_TRUST_BANDS);
		for (let $$index_3 = 0, $$length = each_array_3.length; $$index_3 < $$length; $$index_3++) {
			let band = each_array_3[$$index_3];
			const selected = params.trustBand === band;
			$$renderer.push(`<li class="shrink-0"><a${attr_class(clsx(selected ? SELECTED : UNSELECTED))}${attr("aria-current", selected ? "true" : void 0)}${attr("href", buildSearchHref(params, { trustBand: selected ? null : band }))}>${escape_html(bandLabel(band))}</a></li>`);
		}
		$$renderer.push(`<!--]--></ul> `);
		if (hasActiveFilters(params)) $$renderer.push(`<!--[0--><p class="text-sm"><a${attr_class(clsx(LINK_CLASS))}${attr("href", buildSearchHref(params, {
			raceId: null,
			division: null,
			gender: null,
			raceWithinDays: null,
			trustBand: null,
			country: null,
			hasOpenAuctions: false
		}))}>Clear filters</a></p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></nav>`);
	});
}
//#endregion
//#region src/lib/athlete-search/AthleteCard.svelte
function AthleteCard($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { athlete } = $$props;
		const races = derived(() => `${athlete.upcomingRaceCount} upcoming ${athlete.upcomingRaceCount === 1 ? "race" : "races"}`);
		$$renderer.push(`<li><a${attr_class(`${stringify(CARD_CLASS)} flex min-h-11 flex-col gap-3 hover:bg-surface-muted sm:flex-row sm:items-center sm:justify-between ${stringify(FOCUS_RING_CLASS)}`)}${attr("href", `/athletes/${encodeURIComponent(athlete.id)}`)}><span class="flex min-w-0 flex-col gap-1"><span class="flex min-w-0 items-baseline gap-2"><span class="truncate text-lg font-black tracking-tight">${escape_html(athlete.displayName)}</span> <span class="shrink-0 text-sm text-ink-soft">`);
		CountryFlag($$renderer, { country: athlete.country });
		$$renderer.push(`<!----></span></span> <span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">`);
		if (hasWholeDollars(athlete.lifetimeSponsorshipCents)) $$renderer.push(`<!--[0--><span>Sponsored ${escape_html(formatDollars(athlete.lifetimeSponsorshipCents))}</span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (athlete.upcomingRaceCount > 0) $$renderer.push(`<!--[0--><span>${escape_html(races())}</span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (athlete.hasOpenAuctions) $$renderer.push(`<!--[0--><span${attr_class(`${stringify(BADGE_BASE_CLASS)} ${stringify(BADGE_SUCCESS_CLASS)}`)}>Open auctions</span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></span></span> <span class="sm:w-60 sm:shrink-0">`);
		TrustBadge($$renderer, {
			score: athlete.trust.score,
			band: athlete.trust.band,
			compact: true
		});
		$$renderer.push(`<!----></span></a></li>`);
	});
}
//#endregion
//#region src/lib/athlete-search/ResultsList.svelte
function ResultsList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data, loading } = $$props;
		const params = derived(() => data.params);
		const items = derived(() => data.page?.items ?? []);
		const nextCursor = derived(() => data.page?.nextCursor ?? null);
		const searchActive = derived(() => params().q !== "" || hasActiveFilters(params()));
		const retryHref = derived(() => buildSearchHref(params(), { cursor: params().cursor }));
		$$renderer.push(`<section aria-labelledby="results-heading" class="flex flex-col gap-4"><h2 id="results-heading" class="sr-only">Athletes</h2> `);
		if (loading) $$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Searching...</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (data.status === "rate_limited") $$renderer.push(`<!--[0--><div role="alert"${attr_class(clsx(BANNER_WARN_CLASS))}>Too many searches. Try again in a minute.</div>`);
		else if (data.status === "invalid") $$renderer.push(`<!--[1--><div role="alert"${attr_class(`${stringify(BANNER_WARN_CLASS)} flex flex-wrap items-center gap-x-3 gap-y-1`)}><span>That search could not be understood.</span> <a${attr_class(clsx(LINK_CLASS))} href="/athletes">Reset search</a></div>`);
		else if (data.status === "unavailable") $$renderer.push(`<!--[2--><div role="alert"${attr_class(`${stringify(BANNER_DANGER_CLASS)} flex flex-wrap items-center gap-x-3 gap-y-1`)}><span>Search is unavailable right now.</span> <a${attr_class(clsx(LINK_CLASS))}${attr("href", retryHref())}>Try again</a></div>`);
		else if (items().length === 0) {
			$$renderer.push(`<!--[3--><div role="status" class="flex flex-col gap-2 border-y border-line py-8 text-center">`);
			if (searchActive()) $$renderer.push(`<!--[0--><p class="font-bold text-ink">No athletes match your search.</p> <p class="text-sm text-ink-soft">Try a shorter name or remove a filter.</p> <p><a${attr_class(clsx(LINK_CLASS))} href="/athletes">Clear search and filters</a></p>`);
			else $$renderer.push(`<!--[-1--><p class="font-bold text-ink">No athletes are listed yet.</p> <p class="text-sm text-ink-soft">Athletes appear here once their race entry is verified.</p>`);
			$$renderer.push(`<!--]--></div>`);
		} else {
			$$renderer.push(`<!--[-1--><ul${attr("aria-busy", loading)}${attr_class(`flex flex-col gap-3 transition-opacity ${loading ? "opacity-60" : ""}`)}><!--[-->`);
			const each_array = ensure_array_like(items());
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let athlete = each_array[$$index];
				AthleteCard($$renderer, { athlete });
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]--> `);
		if (data.status === "ok" && (nextCursor() != null || params().cursor != null)) {
			$$renderer.push(`<!--[0--><nav aria-label="Pagination" class="flex flex-wrap items-center gap-3">`);
			if (params().cursor != null) $$renderer.push(`<!--[0--><a${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-10 inline-flex items-center`)}${attr("href", buildSearchHref(params(), { cursor: null }))}>Back to first page</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> `);
			if (nextCursor() != null) $$renderer.push(`<!--[0--><a${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} min-h-10 inline-flex items-center`)}${attr("href", buildSearchHref(params(), { cursor: nextCursor() }))}>Next athletes</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></nav>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/lib/athlete-search/debounced-navigator.ts
var DebouncedNavigator = class {
	delayMs;
	navigate;
	lastNavigated;
	timer = null;
	constructor(delayMs, navigate, lastNavigated = "") {
		this.delayMs = delayMs;
		this.navigate = navigate;
		this.lastNavigated = lastNavigated;
	}
	push(value) {
		this.cancel();
		this.timer = setTimeout(() => {
			const trimmed = value.trim();
			this.timer = null;
			if (trimmed !== this.lastNavigated) {
				this.lastNavigated = trimmed;
				this.navigate(trimmed);
			}
		}, this.delayMs);
	}
	cancel() {
		if (this.timer != null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	}
};
//#endregion
//#region src/lib/athlete-search/sort-options.ts
var SORT_OPTIONS = [
	{
		value: "name",
		label: "Name",
		dirLabels: {
			asc: "A to Z",
			desc: "Z to A"
		},
		requiresRace: false
	},
	{
		value: "sponsored",
		label: "Most sponsored",
		dirLabels: {
			asc: "Least first",
			desc: "Most first"
		},
		requiresRace: false
	},
	{
		value: "soonest",
		label: "Soonest race",
		dirLabels: {
			asc: "Soonest first",
			desc: "Latest first"
		},
		requiresRace: false
	},
	{
		value: "trust",
		label: "Trust score",
		dirLabels: {
			asc: "Lowest first",
			desc: "Highest first"
		},
		requiresRace: false
	},
	{
		value: "finish",
		label: "Race finish position",
		dirLabels: {
			asc: "Best first",
			desc: "Worst first"
		},
		requiresRace: true
	}
];
function dirToggleLabel(sort, dir) {
	const option = SORT_OPTIONS.find((candidate) => candidate.value === sort) ?? SORT_OPTIONS[0];
	const other = dir === "asc" ? "desc" : "asc";
	return `${option.dirLabels[dir]}, switch to ${option.dirLabels[other]}`;
}
//#endregion
//#region src/lib/athlete-search/RacePicker.svelte
function RacePicker($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { races, raceId, onchange } = $$props;
		function optionLabel(race) {
			return `${race.name} - ${formatRaceDate(race.date, race.timezone)}, ${race.location}`;
		}
		function onSelectChange(event) {
			const value = event.currentTarget.value;
			onchange(value === "" ? null : value);
		}
		$$renderer.push(`<div class="flex min-w-0 items-center gap-2"><label for="athlete-race" class="shrink-0 text-sm text-white/80">Race</label> `);
		$$renderer.select({
			id: "athlete-race",
			name: "raceId",
			class: `${stringify(INPUT_CLASS)} min-h-11 min-w-0 flex-1 sm:max-w-md`,
			value: raceId ?? "",
			onchange: onSelectChange
		}, ($$renderer) => {
			$$renderer.option({ value: "" }, ($$renderer) => {
				$$renderer.push(`All races`);
			});
			$$renderer.push(`<!--[-->`);
			const each_array = ensure_array_like(races);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let race = each_array[$$index];
				$$renderer.option({ value: race.id }, ($$renderer) => {
					$$renderer.push(`${escape_html(optionLabel(race))}`);
				});
			}
			$$renderer.push(`<!--]-->`);
		});
		$$renderer.push(`</div>`);
	});
}
//#endregion
//#region src/lib/athlete-search/SearchBox.svelte
function SearchBox($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const DEBOUNCE_MS = 350;
		const GOTO_OPTIONS = {
			replace: true,
			reset: false
		};
		let { params, races = [] } = $$props;
		let text = run(() => params.q);
		run(() => params.q);
		const navigator = new DebouncedNavigator(DEBOUNCE_MS, (value) => {
			goto(buildSearchHref(params, { q: value }), GOTO_OPTIONS);
		}, run(() => params.q));
		const countries = countryOptions();
		const nextDir = derived(() => params.dir === "asc" ? "desc" : "asc");
		const dirLabel = derived(() => dirToggleLabel(params.sort, params.dir));
		const hasRace = derived(() => params.raceId != null);
		onDestroy(() => navigator.cancel());
		function onRaceChange(raceId) {
			navigator.cancel();
			goto(buildSearchHref(params, {
				q: text.trim(),
				raceId
			}), GOTO_OPTIONS);
		}
		function onSortChange(event) {
			navigator.cancel();
			goto(buildSearchHref(params, {
				q: text.trim(),
				sort: event.currentTarget.value
			}), GOTO_OPTIONS);
		}
		function onCountryChange(event) {
			const value = event.currentTarget.value;
			const country = isCountryCode(value) ? value : null;
			navigator.cancel();
			goto(buildSearchHref(params, {
				q: text.trim(),
				country
			}), GOTO_OPTIONS);
		}
		$$renderer.push(`<form method="GET" action="/athletes" role="search" class="flex flex-col gap-3"><div class="flex flex-col gap-1"><label for="athlete-q"${attr_class(`${stringify(LABEL_CLASS)} text-white!`)}>Search athletes by name</label> <div class="flex gap-2"><input id="athlete-q" type="search" name="q"${attr_class(`${stringify(INPUT_CLASS)} min-h-11 min-w-0 flex-1 text-base!`)}${attr("maxlength", 50)} autocomplete="off" placeholder="Search athletes by name"${attr("value", text)}/> <button type="submit"${attr_class(`${stringify(PRIMARY_BUTTON_ON_DARK_CLASS)} min-h-11 px-5`)}>Search</button></div></div> `);
		if (params.division != null) $$renderer.push(`<!--[0--><input type="hidden" name="division"${attr("value", params.division)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (races.length === 0 && params.raceId != null) $$renderer.push(`<!--[0--><input type="hidden" name="raceId"${attr("value", params.raceId)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.hasOpenAuctions) $$renderer.push(`<!--[0--><input type="hidden" name="hasOpenAuctions" value="1"/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.gender != null) $$renderer.push(`<!--[0--><input type="hidden" name="gender"${attr("value", params.gender)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.raceWithinDays != null) $$renderer.push(`<!--[0--><input type="hidden" name="raceWithinDays"${attr("value", params.raceWithinDays)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.trustBand != null) $$renderer.push(`<!--[0--><input type="hidden" name="trustBand"${attr("value", params.trustBand)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.dir !== defaultDirFor(params.sort)) $$renderer.push(`<!--[0--><input type="hidden" name="dir"${attr("value", params.dir)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (races.length > 0) {
			$$renderer.push("<!--[0-->");
			RacePicker($$renderer, {
				races,
				raceId: params.raceId,
				onchange: onRaceChange
			});
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <div class="flex flex-wrap items-center gap-2"><label for="athlete-country" class="text-sm text-white/80">Country</label> `);
		$$renderer.select({
			id: "athlete-country",
			name: "country",
			class: `${stringify(INPUT_CLASS)} min-h-11 min-w-0 max-w-full`,
			value: params.country ?? "",
			onchange: onCountryChange
		}, ($$renderer) => {
			$$renderer.option({ value: "" }, ($$renderer) => {
				$$renderer.push(`Any country`);
			});
			$$renderer.push(`<!--[-->`);
			const each_array = ensure_array_like(countries);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let option = each_array[$$index];
				$$renderer.option({ value: option.code }, ($$renderer) => {
					$$renderer.push(`${escape_html(option.name)}`);
				});
			}
			$$renderer.push(`<!--]-->`);
		});
		$$renderer.push(` <label for="athlete-sort" class="text-sm text-white/80">Sort by</label> `);
		$$renderer.select({
			id: "athlete-sort",
			name: "sort",
			class: `${stringify(INPUT_CLASS)} min-h-11 min-w-0`,
			value: params.sort,
			"aria-describedby": hasRace() ? void 0 : "athlete-sort-hint",
			onchange: onSortChange
		}, ($$renderer) => {
			$$renderer.push(`<!--[-->`);
			const each_array_1 = ensure_array_like(SORT_OPTIONS);
			for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
				let option = each_array_1[$$index_1];
				$$renderer.option({
					value: option.value,
					disabled: option.requiresRace && !hasRace()
				}, ($$renderer) => {
					$$renderer.push(`${escape_html(option.label)}`);
				});
			}
			$$renderer.push(`<!--]-->`);
		});
		$$renderer.push(` <a${attr_class(`inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-white/40 text-white hover:bg-white/10 ${stringify(FOCUS_RING_ON_DARK_CLASS)}`)}${attr("href", buildSearchHref(params, { dir: nextDir() }))}${attr("aria-label", dirLabel())}${attr("title", dirLabel())}><svg aria-hidden="true" viewBox="0 0 24 24"${attr_class(`size-5 fill-none stroke-current stroke-2 ${params.dir === "desc" ? "rotate-180" : ""}`)} stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"></path></svg></a> `);
		if (!hasRace()) $$renderer.push(`<!--[0--><p id="athlete-sort-hint" class="basis-full text-xs text-white/70">Pick a race first to sort by race finish position.</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div></form>`);
	});
}
//#endregion
//#region src/routes/athletes/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const loading = derived(() => navigating.to?.url.pathname === "/athletes");
		head("ao6bsd", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Find athletes | Hyrox Sponsor</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">`);
		PageHeader($$renderer, {
			variant: "hero",
			eyebrow: "Hyrox Sponsor",
			title: "Find athletes",
			children: ($$renderer) => {
				SearchBox($$renderer, {
					params: data.params,
					races: data.races
				});
			},
			$$slots: { default: true }
		});
		$$renderer.push(`<!----> `);
		FilterChips($$renderer, {
			params: data.params,
			races: data.races
		});
		$$renderer.push(`<!----> `);
		ResultsList($$renderer, {
			data,
			loading: loading()
		});
		$$renderer.push(`<!----> <p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/results">Race results</a></p></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
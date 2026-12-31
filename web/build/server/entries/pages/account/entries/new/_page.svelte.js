import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../../chunks/server2.js";
import "../../../../../chunks/index-server.js";
import { t as session } from "../../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../../chunks/navigation.js";
import { D as SECONDARY_BUTTON_CLASS, T as PRIMARY_BUTTON_CLASS, _ as HINT_CLASS, d as ERROR_CLASS, m as FOCUS_RING_CLASS, o as BANNER_DANGER_CLASS, u as CARD_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../../../chunks/ui-classes.js";
import { t as formatRaceDate } from "../../../../../chunks/format-race-date.js";
import { t as DIVISION_CODES } from "../../../../../chunks/results-types.js";
import { t as createResultsApi } from "../../../../../chunks/results-api.js";
import { t as AuthGate } from "../../../../../chunks/AuthGate.js";
import { t as PageHeader } from "../../../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../../../chunks/division-label.js";
import { n as authedEntryApi, t as API_BASE_URL } from "../../../../../chunks/authed-entry-api.js";
import { t as Breadcrumbs } from "../../../../../chunks/Breadcrumbs.js";
//#region src/lib/entries/CataloguePicker.svelte
function CataloguePicker($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { races, selectedId, onselect, hasMore, onloadmore, loading, error, onretry, invalidMessage = null } = $$props;
		$$renderer.push(`<fieldset id="log-entry-race" tabindex="-1"${attr_class(`flex min-w-0 flex-col gap-2 ${stringify(FOCUS_RING_CLASS)}`)}${attr("aria-describedby", invalidMessage == null ? void 0 : "log-entry-race-error")}><legend${attr_class(clsx(LABEL_CLASS))}>Pick your race</legend> `);
		if (error != null) $$renderer.push(`<!--[0--><div class="flex flex-col items-start gap-2"><p role="alert"${attr_class(clsx(ERROR_CLASS))}>${escape_html(error)}</p> <button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 px-4`)}>Try again</button></div>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (races.length === 0 && loading) $$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading races...</p>`);
		else if (races.length === 0 && error == null) $$renderer.push(`<!--[1--><p class="text-sm text-ink-soft">No races to pick from yet. Add yours below.</p>`);
		else {
			$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-2"><!--[-->`);
			const each_array = ensure_array_like(races);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let race = each_array[$$index];
				$$renderer.push(`<li><label${attr_class(`${stringify(CARD_CLASS)} flex min-h-11 cursor-pointer items-start gap-3 has-[:checked]:border-2 has-[:checked]:border-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-volt-dark`)}><input type="radio" name="catalogue-race" class="mt-1 size-5 shrink-0 accent-pitch"${attr("value", race.id)}${attr("checked", selectedId === race.id, true)}/> <span class="flex flex-col gap-0.5"><span class="font-semibold">${escape_html(race.name)}</span> <span class="text-sm text-ink-soft">${escape_html(formatRaceDate(race.date, race.timezone))} · ${escape_html(race.location)}</span></span></label></li>`);
			}
			$$renderer.push(`<!--]--></ul> `);
			if (hasMore) $$renderer.push(`<!--[0--><button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 self-start px-4`)}${attr("disabled", loading, true)}${attr("aria-busy", loading)}>${escape_html(loading ? "Loading..." : "Load more races")}</button>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->`);
		}
		$$renderer.push(`<!--]--> `);
		if (invalidMessage != null) $$renderer.push(`<!--[0--><p id="log-entry-race-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(invalidMessage)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></fieldset>`);
	});
}
//#endregion
//#region src/lib/entries/timezone-options.ts
var COMMON_TIMEZONES = [
	"Europe/London",
	"Europe/Paris",
	"Europe/Berlin",
	"Europe/Madrid",
	"Europe/Rome",
	"Europe/Amsterdam",
	"America/New_York",
	"America/Chicago",
	"America/Los_Angeles",
	"Asia/Dubai",
	"Asia/Singapore",
	"Australia/Sydney",
	"UTC"
];
function isValidTimezone(name) {
	if (name.trim() === "") return false;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: name });
		return true;
	} catch {
		return false;
	}
}
function defaultTimezone() {
	const resolved = new Intl.DateTimeFormat().resolvedOptions().timeZone;
	return isValidTimezone(resolved) ? resolved : "UTC";
}
//#endregion
//#region src/lib/entries/LogEntryForm.svelte
function LogEntryForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { races, hasMore, catalogueLoading, catalogueError, onloadmore, onretry, submitEntry, onlogged } = $$props;
		const DEFAULT_START_TIME = "08:00";
		const FIELD_CLASS = `${INPUT_CLASS} min-h-11`;
		let selected = null;
		let name = "";
		let location = "";
		let date = "";
		let time = DEFAULT_START_TIME;
		let timezone = defaultTimezone();
		let division = "";
		let errors = {};
		let serverError = null;
		let pending = false;
		const showManualFields = derived(() => selected == null && races.length === 0 && !catalogueLoading);
		derived(() => showManualFields() ? "manual" : selected == null ? "none" : "catalogue");
		function choose(race) {
			selected = race;
			serverError = null;
			errors = {
				...errors,
				race: void 0
			};
		}
		function fieldId(field) {
			return `log-entry-${field}`;
		}
		function describedBy(field, hintId) {
			const ids = [hintId, errors[field] == null ? null : `${fieldId(field)}-error`].filter((id) => id != null);
			return ids.length === 0 ? void 0 : ids.join(" ");
		}
		$$renderer.push(`<form class="flex w-full max-w-md flex-col gap-6" novalidate="">`);
		if (!showManualFields()) {
			$$renderer.push("<!--[0-->");
			CataloguePicker($$renderer, {
				races,
				selectedId: selected?.id ?? null,
				onselect: choose,
				hasMore,
				onloadmore,
				loading: catalogueLoading,
				error: catalogueError,
				onretry,
				invalidMessage: errors.race ?? null
			});
			$$renderer.push(`<!----> `);
			if (selected != null) $$renderer.push(`<!--[0--><section aria-label="Selected race" class="flex flex-col gap-1 rounded border border-line bg-surface-muted p-3 text-sm"><p class="font-semibold">${escape_html(selected.name)}</p> <p class="text-ink-soft">${escape_html(formatRaceDate(selected.date, selected.timezone))} · ${escape_html(selected.location)} · ${escape_html(selected.timezone)}</p> <button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} mt-1 min-h-11 self-start px-4`)}>Edit details</button></section>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 self-start px-4`)}>My race isn't listed</button>`);
		} else {
			$$renderer.push("<!--[-1-->");
			if (catalogueError != null) $$renderer.push(`<!--[0--><div class="flex flex-col items-start gap-2"><p role="alert"${attr_class(clsx(ERROR_CLASS))}>${escape_html(catalogueError)}</p> <button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 px-4`)}>Try again</button></div>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <fieldset class="flex flex-col gap-4"><legend${attr_class(`${stringify(LABEL_CLASS)} mb-3`)}>Race details</legend> <div class="flex flex-col gap-1"><label for="log-entry-name"${attr_class(clsx(LABEL_CLASS))}>Race name</label> <input id="log-entry-name"${attr_class(clsx(FIELD_CLASS))} type="text" maxlength="120" autocomplete="off"${attr("aria-invalid", errors.name != null)}${attr("aria-describedby", describedBy("name"))}${attr("value", name)}/> `);
			if (errors.name != null) $$renderer.push(`<!--[0--><p id="log-entry-name-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.name)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="log-entry-location"${attr_class(clsx(LABEL_CLASS))}>Location</label> <input id="log-entry-location"${attr_class(clsx(FIELD_CLASS))} type="text" maxlength="120" autocomplete="off"${attr("aria-invalid", errors.location != null)}${attr("aria-describedby", describedBy("location", "log-entry-location-hint"))}${attr("value", location)}/> <p id="log-entry-location-hint"${attr_class(clsx(HINT_CLASS))}>City and country, for example Paris, France.</p> `);
			if (errors.location != null) $$renderer.push(`<!--[0--><p id="log-entry-location-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.location)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div> <div class="grid grid-cols-2 gap-3"><div class="flex flex-col gap-1"><label for="log-entry-date"${attr_class(clsx(LABEL_CLASS))}>Race date</label> <input id="log-entry-date"${attr_class(clsx(FIELD_CLASS))} type="date"${attr("aria-invalid", errors.date != null)}${attr("aria-describedby", describedBy("date"))}${attr("value", date)}/> `);
			if (errors.date != null) $$renderer.push(`<!--[0--><p id="log-entry-date-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.date)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="log-entry-time"${attr_class(clsx(LABEL_CLASS))}>Start time</label> <input id="log-entry-time"${attr_class(clsx(FIELD_CLASS))} type="time"${attr("aria-invalid", errors.time != null)}${attr("aria-describedby", describedBy("time"))}${attr("value", time)}/> `);
			if (errors.time != null) $$renderer.push(`<!--[0--><p id="log-entry-time-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.time)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div></div> <div class="flex flex-col gap-1"><label for="log-entry-timezone"${attr_class(clsx(LABEL_CLASS))}>Time zone</label> <input id="log-entry-timezone"${attr_class(clsx(FIELD_CLASS))} type="text" list="log-entry-timezones" autocomplete="off" autocapitalize="off" spellcheck="false"${attr("aria-invalid", errors.timezone != null)}${attr("aria-describedby", describedBy("timezone", "log-entry-timezone-hint"))}${attr("value", timezone)}/> <datalist id="log-entry-timezones"><!--[-->`);
			const each_array = ensure_array_like(COMMON_TIMEZONES);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let zone = each_array[$$index];
				$$renderer.option({ value: zone }, ($$renderer) => {});
			}
			$$renderer.push(`<!--]--></datalist> <p id="log-entry-timezone-hint"${attr_class(clsx(HINT_CLASS))}>Where the race takes place. Date and time are read in this zone.</p> `);
			if (errors.timezone != null) $$renderer.push(`<!--[0--><p id="log-entry-timezone-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.timezone)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div></fieldset> `);
			if (races.length > 0 || catalogueLoading) $$renderer.push(`<!--[0--><button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 self-start px-4`)}>Pick from the list instead</button>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->`);
		}
		$$renderer.push(`<!--]--> <div class="flex flex-col gap-1"><label for="log-entry-division"${attr_class(clsx(LABEL_CLASS))}>Division</label> `);
		$$renderer.select({
			id: "log-entry-division",
			class: FIELD_CLASS,
			"aria-invalid": errors.division != null,
			"aria-describedby": describedBy("division"),
			value: division
		}, ($$renderer) => {
			$$renderer.option({
				value: "",
				disabled: true
			}, ($$renderer) => {
				$$renderer.push(`Choose your division`);
			});
			$$renderer.push(`<!--[-->`);
			const each_array_1 = ensure_array_like(DIVISION_CODES);
			for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
				let code = each_array_1[$$index_1];
				$$renderer.option({ value: code }, ($$renderer) => {
					$$renderer.push(`${escape_html(divisionLabel(code))}`);
				});
			}
			$$renderer.push(`<!--]-->`);
		});
		$$renderer.push(` `);
		if (errors.division != null) $$renderer.push(`<!--[0--><p id="log-entry-division-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(errors.division)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div role="alert">`);
		if (serverError != null) $$renderer.push(`<!--[0--><p${attr_class(clsx(BANNER_DANGER_CLASS))}>${escape_html(serverError)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button type="submit"${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} min-h-11`)}${attr("disabled", pending, true)}${attr("aria-busy", pending)}>${escape_html("Add race")}</button></form>`);
	});
}
//#endregion
//#region src/routes/account/entries/new/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const entryApi = authedEntryApi();
		const resultsApi = createResultsApi({ baseUrl: API_BASE_URL });
		let races = [];
		let nextCursor = null;
		let catalogueLoading = true;
		let catalogueError = null;
		async function loadRaces(cursor) {
			catalogueLoading = true;
			catalogueError = null;
			const result = await resultsApi.listRaces(cursor);
			if (result.ok) {
				races = cursor == null ? result.value.items : [...races, ...result.value.items];
				nextCursor = result.value.nextCursor;
			} else catalogueError = "We could not load the race list. You can try again or add your race yourself.";
			catalogueLoading = false;
		}
		function loadMore() {
			if (nextCursor != null) loadRaces(nextCursor);
		}
		async function submitEntry(input) {
			const athleteId = session.athlete?.id;
			if (athleteId == null) return {
				ok: false,
				status: 401,
				code: "not_authenticated"
			};
			return entryApi.logRace(athleteId, input);
		}
		function handleLogged(raceEntryId) {
			goto(`/account/entries/${encodeURIComponent(raceEntryId)}`);
		}
		head("199y6wu", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Add a race</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">`);
				Breadcrumbs($$renderer, { items: [{
					label: "My entries",
					href: "/account/entries"
				}, { label: "Add race" }] });
				$$renderer.push(`<!----> `);
				PageHeader($$renderer, {
					eyebrow: "Your account",
					title: "Add a race",
					subtitle: "Tell us which race you are entering. Next you will upload your bib or entry confirmation so staff can verify it."
				});
				$$renderer.push(`<!----> `);
				LogEntryForm($$renderer, {
					races,
					hasMore: nextCursor != null,
					catalogueLoading,
					catalogueError,
					onloadmore: loadMore,
					onretry: () => void loadRaces(),
					submitEntry,
					onlogged: handleLogged
				});
				$$renderer.push(`<!----></div>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
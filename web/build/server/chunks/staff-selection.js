import { f as attr, g as escape_html, i as derived, p as clsx, s as props_id, t as attr_class } from "./server2.js";
import { D as SECONDARY_BUTTON_CLASS, T as PRIMARY_BUTTON_CLASS, _ as HINT_CLASS, d as ERROR_CLASS, k as STAFF_DESTRUCTIVE_BUTTON_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "./ui-classes.js";
import { t as divisionLabel } from "./division-label.js";
//#region src/lib/staff/kit/StaffFilterBar.svelte
function StaffFilterBar($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const searchId = props_id($$renderer);
		let { query, onQuery, searchLabel = "Search", filters, filterActive = false, onClear, countLabel } = $$props;
		let showClear = derived(() => query !== "" || filterActive);
		$$renderer.push(`<div class="flex flex-col gap-2"><div class="flex flex-wrap items-end gap-3"><div class="flex min-w-48 flex-1 flex-col gap-1"><label${attr("for", searchId)}${attr_class(clsx(LABEL_CLASS))}>${escape_html(searchLabel)}</label> <input${attr("id", searchId)} type="search"${attr_class(clsx(INPUT_CLASS))}${attr("value", query)}/></div> `);
		filters?.($$renderer);
		$$renderer.push(`<!----> `);
		if (showClear() && onClear != null) $$renderer.push(`<!--[0--><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Clear filters</button>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <p aria-live="polite" class="text-sm text-ink-soft">${escape_html(countLabel)}</p></div>`);
	});
}
//#endregion
//#region src/lib/staff/staff-queue-filter.ts
function filterQueue(items, query, division) {
	const needle = query.trim().toLowerCase();
	return items.filter((item) => {
		if (division !== "" && item.division !== division) return false;
		return needle === "" || item.raceName.toLowerCase().includes(needle) || item.athleteName.toLowerCase().includes(needle);
	});
}
function divisionOptions(items) {
	return [...new Set(items.map((item) => item.division))].map((code) => ({
		value: code,
		label: divisionLabel(code)
	})).sort((left, right) => left.label.localeCompare(right.label));
}
//#endregion
//#region src/lib/staff/staff-waiting.ts
var MINUTE_MS = 6e4;
var HOUR_MS = 36e5;
var DAY_MS = 864e5;
function waitingDuration(submittedAt, now) {
	const elapsedMs = Math.max(0, now.getTime() - new Date(submittedAt).getTime());
	if (elapsedMs < HOUR_MS) return `${Math.floor(elapsedMs / MINUTE_MS)}m`;
	if (elapsedMs < DAY_MS) return `${Math.floor(elapsedMs / HOUR_MS)}h`;
	return `${Math.floor(elapsedMs / DAY_MS)}d`;
}
//#endregion
//#region src/lib/staff/kit/StaffConfirmDialog.svelte
function StaffConfirmDialog($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const uid = props_id($$renderer);
		let { open, title, consequence, confirmLabel, tone = "neutral", notes, busy = false, error = null, onConfirm, onCancel } = $$props;
		const titleId = `${uid}-title`;
		const consequenceId = `${uid}-consequence`;
		const notesId = `${uid}-notes`;
		let noteText = "";
		let trimmedNotes = derived(() => noteText.trim());
		let notesInvalid = derived(() => notes != null && (notes.required && trimmedNotes() === "" || 0 > notes.max));
		let confirmDisabled = derived(() => busy || notesInvalid());
		$$renderer.push(`<dialog${attr("aria-labelledby", titleId)}${attr("aria-describedby", consequenceId)} class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded border border-line-strong bg-surface p-5 text-ink backdrop:bg-pitch/60"><div class="flex flex-col gap-4"><h2${attr("id", titleId)} class="text-lg font-semibold">${escape_html(title)}</h2> <p${attr("id", consequenceId)} class="text-sm text-ink">${escape_html(consequence)}</p> `);
		if (notes != null) {
			$$renderer.push(`<!--[0--><div class="flex flex-col gap-1"><label${attr("for", notesId)}${attr_class(clsx(LABEL_CLASS))}>${escape_html(notes.label)}</label> <textarea${attr("id", notesId)} rows="3"${attr("maxlength", notes.max)}${attr_class(clsx(INPUT_CLASS))}>`);
			const $$body = escape_html(noteText);
			if ($$body) $$renderer.push(`${$$body}`);
			$$renderer.push(`</textarea> <p${attr_class(clsx(HINT_CLASS))}>${escape_html(0)}/${escape_html(notes.max)}</p></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (error != null) $$renderer.push(`<!--[0--><p role="alert"${attr_class(clsx(ERROR_CLASS))}>${escape_html(error)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <div class="flex flex-wrap justify-end gap-2"><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("disabled", busy, true)}>Cancel</button> <button type="button"${attr_class(clsx(tone === "destructive" ? STAFF_DESTRUCTIVE_BUTTON_CLASS : PRIMARY_BUTTON_CLASS))}${attr("disabled", confirmDisabled(), true)}>${escape_html(busy ? "Working..." : confirmLabel)}</button></div></div></dialog>`);
	});
}
//#endregion
//#region src/lib/staff/kit/StaffDecisionBar.svelte
function StaffDecisionBar($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { resetKey, noun, approve, reject, staleCodes, errorMessage, onReviewed, onStale } = $$props;
		const REASON_MAX = 500;
		let approveArmed = false;
		let rejectOpen = false;
		let busy = false;
		let actionError = null;
		async function run(request, outcome) {
			busy = true;
			actionError = null;
			try {
				const result = await request();
				if (result.ok) {
					rejectOpen = false;
					onReviewed(outcome);
				} else if (staleCodes.has(result.code)) {
					rejectOpen = false;
					onStale(result.code);
				} else actionError = errorMessage(result.code, result.status);
			} catch {
				actionError = errorMessage("request_failed");
			} finally {
				busy = false;
				approveArmed = false;
			}
		}
		function closeReject() {
			rejectOpen = false;
			actionError = null;
		}
		$$renderer.push(`<div class="flex flex-col gap-2"><div class="flex flex-wrap items-center gap-2"><button type="button"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", busy, true)}>${escape_html(approveArmed ? "Confirm approve" : "Approve")}</button> `);
		if (approveArmed) $$renderer.push(`<!--[0--><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("disabled", busy, true)}>Cancel</button>`);
		else $$renderer.push(`<!--[-1--><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("disabled", busy, true)}>Reject</button>`);
		$$renderer.push(`<!--]--></div> <p aria-live="polite"${attr_class(clsx(approveArmed ? HINT_CLASS : "sr-only"))}>${escape_html(approveArmed ? `Press Confirm approve again to approve this ${noun}.` : "")}</p> `);
		if (actionError != null && !rejectOpen) $$renderer.push(`<!--[0--><p role="alert"${attr_class(clsx(ERROR_CLASS))}>${escape_html(actionError)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> `);
		StaffConfirmDialog($$renderer, {
			open: rejectOpen,
			title: `Reject this ${noun}`,
			consequence: "The athlete will see this reason and can resubmit.",
			confirmLabel: `Reject ${noun}`,
			tone: "destructive",
			notes: {
				label: "Reason for rejection",
				required: true,
				max: REASON_MAX
			},
			busy,
			error: rejectOpen ? actionError : null,
			onConfirm: (reason) => void run(() => reject(reason), "rejected"),
			onCancel: closeReject
		});
		$$renderer.push(`<!---->`);
	});
}
//#endregion
//#region src/lib/staff/kit/StaffSignedImage.svelte
function StaffSignedImage($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { load, alt } = $$props;
		$$renderer.push(`<div class="flex flex-col gap-2">`);
		$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading image...</p>`);
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
//#region src/lib/staff/kit/StaffSplitView.svelte
function StaffSplitView($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { hasSelection, selectionKey = null, detailLabel, listLabel = "List", emptyLabel = "Select an entry", onBack, list, detail } = $$props;
		$$renderer.push(`<div class="grid gap-4 md:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]"><div${attr_class(clsx(hasSelection ? "hidden md:block" : "block"))}><h2 tabindex="-1" class="sr-only focus:outline-none">${escape_html(listLabel)}</h2> `);
		list($$renderer);
		$$renderer.push(`<!----></div> <section tabindex="-1"${attr("aria-label", detailLabel)} aria-live="off"${attr_class(`${hasSelection ? "flex" : "hidden md:flex"} min-w-0 flex-col gap-3 focus:outline-none`)}>`);
		if (hasSelection) {
			$$renderer.push(`<!--[0--><div class="md:hidden"><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Back to list</button></div> `);
			detail($$renderer);
			$$renderer.push(`<!---->`);
		} else $$renderer.push(`<!--[-1--><p class="rounded border border-dashed border-line p-6 text-sm text-ink-soft">${escape_html(emptyLabel)}</p>`);
		$$renderer.push(`<!--]--></section></div>`);
	});
}
//#endregion
//#region src/lib/staff/kit/staff-selection.ts
var SELECTED_PARAM = "selected";
function readSelected(url) {
	const value = url.searchParams.get(SELECTED_PARAM);
	return value == null || value === "" ? null : value;
}
function selectedHref(url, id) {
	const params = new URLSearchParams(url.searchParams.toString());
	if (id == null) params.delete(SELECTED_PARAM);
	else params.set(SELECTED_PARAM, id);
	const query = params.toString();
	return query === "" ? url.pathname : `${url.pathname}?${query}`;
}
//#endregion
export { StaffDecisionBar as a, filterQueue as c, StaffSignedImage as i, StaffFilterBar as l, selectedHref as n, waitingDuration as o, StaffSplitView as r, divisionOptions as s, readSelected as t };

//# sourceMappingURL=staff-selection.js.map
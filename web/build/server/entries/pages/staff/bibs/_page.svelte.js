import { a as ensure_array_like, f as attr, g as escape_html, i as derived, o as head, p as clsx, s as props_id, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { n as page } from "../../../../chunks/state.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { A as STAFF_PAGE_CLASS, M as STAFF_ROW_CLASS, N as STAFF_ROW_SELECTED_CLASS, c as BANNER_WARN_CLASS, j as STAFF_PANEL_CLASS, s as BANNER_SUCCESS_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../../chunks/ui-classes.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, r as sendNoContent } from "../../../../chunks/api-result.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../../chunks/division-label.js";
import { a as StaffDecisionBar, c as filterQueue, i as StaffSignedImage, l as StaffFilterBar, n as selectedHref, o as waitingDuration, r as StaffSplitView, s as divisionOptions, t as readSelected } from "../../../../chunks/staff-selection.js";
import { n as StaffStat, t as StaffStateMessage } from "../../../../chunks/StaffStateMessage.js";
import { t as StaffAuthGate } from "../../../../chunks/StaffAuthGate.js";
//#region src/lib/staff/StaffBibQueue.svelte
function StaffBibQueue($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const divisionId = props_id($$renderer);
		let { items, pendingTotal, selectedId, onSelect, now = /* @__PURE__ */ new Date() } = $$props;
		let query = "";
		let division = "";
		let visible = derived(() => filterQueue(items, query, division));
		let divisions = derived(() => divisionOptions(items));
		let filterActive = derived(() => division !== "");
		function clear() {
			query = "";
			division = "";
		}
		if (items.length === 0) $$renderer.push(`<!--[0--><p role="status" class="max-w-md text-sm text-ink-soft">No bib numbers awaiting review.</p>`);
		else {
			$$renderer.push(`<!--[-1--><div class="flex flex-col gap-3">`);
			{
				function filters($$renderer) {
					$$renderer.push(`<div class="flex flex-col gap-1"><label${attr("for", divisionId)}${attr_class(clsx(LABEL_CLASS))}>Division</label> `);
					$$renderer.select({
						id: divisionId,
						class: INPUT_CLASS,
						value: division
					}, ($$renderer) => {
						$$renderer.option({ value: "" }, ($$renderer) => {
							$$renderer.push(`All divisions`);
						});
						$$renderer.push(`<!--[-->`);
						const each_array = ensure_array_like(divisions());
						for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
							let option = each_array[$$index];
							$$renderer.option({ value: option.value }, ($$renderer) => {
								$$renderer.push(`${escape_html(option.label)}`);
							});
						}
						$$renderer.push(`<!--]-->`);
					});
					$$renderer.push(`</div>`);
				}
				StaffFilterBar($$renderer, {
					query,
					onQuery: (value) => query = value,
					searchLabel: "Search race or athlete",
					filterActive: filterActive(),
					onClear: clear,
					countLabel: `Showing ${visible().length} of ${pendingTotal} awaiting review`,
					filters,
					$$slots: { filters: true }
				});
			}
			$$renderer.push(`<!----> `);
			if (visible().length === 0) $$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">No entries match these filters.</p>`);
			else {
				$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-2"><!--[-->`);
				const each_array_1 = ensure_array_like(visible());
				for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
					let item = each_array_1[$$index_1];
					const isSelected = item.raceEntryId === selectedId;
					$$renderer.push(`<li><button type="button"${attr("aria-current", isSelected ? "true" : void 0)}${attr_class(clsx(isSelected ? STAFF_ROW_SELECTED_CLASS : STAFF_ROW_CLASS))}><span class="font-medium">${escape_html(item.athleteName)}</span> <span class="text-sm text-ink-soft">${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</span> <dl class="mt-1 grid grid-cols-3 gap-2">`);
					StaffStat($$renderer, {
						label: "Bib number",
						value: item.bibNumber ?? "None"
					});
					$$renderer.push(`<!----> `);
					StaffStat($$renderer, {
						label: "Division",
						value: divisionLabel(item.division)
					});
					$$renderer.push(`<!----> `);
					StaffStat($$renderer, {
						label: "Waiting",
						value: waitingDuration(item.submittedAt, now)
					});
					$$renderer.push(`<!----></dl></button></li>`);
				}
				$$renderer.push(`<!--]--></ul>`);
			}
			$$renderer.push(`<!--]--></div>`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/staff/staff-bib-api.ts
function jsonPost(body) {
	return {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body)
	};
}
function createStaffBibApi(baseUrl, authedFetch) {
	const entryPath = (raceEntryId) => `${baseUrl}/staff/race-entries/${encodeURIComponent(raceEntryId)}`;
	return {
		listAwaitingReview() {
			return sendJson(authedFetch, `${baseUrl}/staff/race-entries/awaiting-review`, { method: "GET" });
		},
		getDocumentUrl(raceEntryId) {
			return sendJson(authedFetch, `${entryPath(raceEntryId)}/verification-document-url`, { method: "GET" });
		},
		approve(raceEntryId, reviewedDocumentKey) {
			return sendNoContent(authedFetch, `${entryPath(raceEntryId)}/verification/approve`, jsonPost({ reviewedDocumentKey }));
		},
		reject(raceEntryId, reviewedDocumentKey, reason) {
			return sendNoContent(authedFetch, `${entryPath(raceEntryId)}/verification/reject`, jsonPost({
				reviewedDocumentKey,
				reason
			}));
		}
	};
}
//#endregion
//#region src/lib/staff/authed-staff-bib-api.ts
function authedStaffBibApi() {
	return createStaffBibApi("http://localhost:3000", createAuthedFetch({ session: staffSession }));
}
//#endregion
//#region src/lib/staff/staff-bib-errors.ts
var MESSAGES = {
	race_entry_not_found: "This bib entry could not be found.",
	verification_document_not_found: "This entry has no bib document to review.",
	verification_not_pending: "This bib was already reviewed by someone else.",
	verification_document_changed: "The athlete uploaded a new document.",
	rejection_reason_required: "A reason is required to reject this bib.",
	validation_failed: "Check the details and try again.",
	invalid_token: "Your session has expired. Sign in again.",
	not_authenticated: "Sign in again to continue.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
var STAFF_BIB_STALE_CODES = /* @__PURE__ */ new Set([
	"race_entry_not_found",
	"verification_not_pending",
	"verification_document_changed"
]);
function staffBibErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/staff/StaffBibReview.svelte
function StaffBibReview($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { item, api = authedStaffBibApi(), onReviewed, onStale } = $$props;
		async function loadDocument() {
			return api.getDocumentUrl(item.raceEntryId);
		}
		$$renderer.push(`<div class="flex max-w-3xl flex-col gap-4"><header class="flex flex-col gap-1"><h2 class="text-lg font-semibold">${escape_html(item.athleteName)}</h2> <p class="text-sm text-ink-soft">${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</p></header> <dl role="group" aria-label="Bib summary"${attr_class(`${STAFF_PANEL_CLASS} grid grid-cols-2 gap-3 sm:grid-cols-3`)}>`);
		StaffStat($$renderer, {
			label: "Bib number",
			value: item.bibNumber ?? "None"
		});
		$$renderer.push(`<!----> `);
		StaffStat($$renderer, {
			label: "Division",
			value: divisionLabel(item.division)
		});
		$$renderer.push(`<!----> `);
		StaffStat($$renderer, {
			label: "Submitted",
			value: formatRaceDate(item.submittedAt, "UTC")
		});
		$$renderer.push(`<!----></dl> <!---->`);
		StaffSignedImage($$renderer, {
			load: loadDocument,
			alt: `Bib document for ${item.athleteName}`
		});
		$$renderer.push(`<!----> `);
		StaffDecisionBar($$renderer, {
			resetKey: `${item.raceEntryId}:${item.documentKey}`,
			noun: "bib",
			approve: () => api.approve(item.raceEntryId, item.documentKey),
			reject: (reason) => api.reject(item.raceEntryId, item.documentKey, reason),
			staleCodes: STAFF_BIB_STALE_CODES,
			errorMessage: staffBibErrorMessage,
			onReviewed,
			onStale
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
//#region src/routes/staff/bibs/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedStaffBibApi();
		let items = null;
		let pendingTotal = 0;
		let selectedId = readSelected(page.url);
		let loadError = null;
		let loadStatus = "loading";
		let reviewNotice = null;
		let staleMessage = null;
		let queueItems = derived(() => items ?? []);
		let selected = derived(() => items?.find((entry) => entry.raceEntryId === selectedId) ?? null);
		async function loadQueue() {
			loadError = null;
			if (items == null) loadStatus = "loading";
			try {
				const result = await api.listAwaitingReview();
				if (result.ok) {
					items = result.value.items;
					pendingTotal = result.value.pendingTotal;
					loadStatus = "loaded";
				} else {
					loadError = staffBibErrorMessage(result.code, result.status);
					loadStatus = "error";
				}
			} catch {
				loadError = staffBibErrorMessage("request_failed");
				loadStatus = "error";
			}
		}
		function select(raceEntryId) {
			selectedId = raceEntryId;
			goto(selectedHref(page.url, raceEntryId), {
				replace: true,
				reset: false
			});
		}
		function handleSelect(raceEntryId) {
			reviewNotice = null;
			staleMessage = null;
			select(raceEntryId);
		}
		function handleReviewed(outcome) {
			reviewNotice = outcome === "approved" ? "Bib approved." : "Bib rejected.";
			staleMessage = null;
			select(null);
			loadQueue();
		}
		function handleStale(code) {
			reviewNotice = null;
			staleMessage = staffBibErrorMessage(code);
			select(null);
			loadQueue();
		}
		head("ylhba2", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Bib review</title>`);
			});
		});
		StaffAuthGate($$renderer, {
			session: staffSession,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<div${attr_class(clsx(STAFF_PAGE_CLASS))}>`);
				PageHeader($$renderer, {
					eyebrow: "Staff",
					title: "Bib review queue",
					subtitle: "Bib number documents awaiting verification, oldest first."
				});
				$$renderer.push(`<!----> <div role="status" class="empty:hidden">`);
				if (staleMessage != null) $$renderer.push(`<!--[0--><p${attr_class(clsx(BANNER_WARN_CLASS))}>${escape_html(staleMessage)} The list was refreshed.</p>`);
				else if (reviewNotice != null) $$renderer.push(`<!--[1--><p${attr_class(clsx(BANNER_SUCCESS_CLASS))}>${escape_html(reviewNotice)}</p>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></div> `);
				if (loadError != null) {
					$$renderer.push("<!--[0-->");
					StaffStateMessage($$renderer, {
						variant: "error",
						message: loadError,
						onRetry: () => void loadQueue()
					});
				} else if (loadStatus === "loading") {
					$$renderer.push("<!--[1-->");
					StaffStateMessage($$renderer, {
						variant: "loading",
						message: "Loading bib review queue..."
					});
				} else if (items != null) {
					$$renderer.push("<!--[2-->");
					{
						function list($$renderer) {
							StaffBibQueue($$renderer, {
								items: queueItems(),
								pendingTotal,
								selectedId: selected()?.raceEntryId ?? null,
								onSelect: handleSelect
							});
						}
						function detail($$renderer) {
							if (selected() != null) {
								$$renderer.push(`<!--[0--><!---->`);
								StaffBibReview($$renderer, {
									item: selected(),
									api,
									onReviewed: handleReviewed,
									onStale: handleStale
								});
								$$renderer.push(`<!---->`);
							} else $$renderer.push("<!--[-1-->");
							$$renderer.push(`<!--]-->`);
						}
						StaffSplitView($$renderer, {
							hasSelection: selected() != null,
							selectionKey: selected()?.raceEntryId ?? null,
							listLabel: "Bib review queue",
							detailLabel: "Bib review",
							onBack: () => select(null),
							list,
							detail,
							$$slots: {
								list: true,
								detail: true
							}
						});
					}
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></div>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
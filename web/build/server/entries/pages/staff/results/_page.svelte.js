import { a as ensure_array_like, f as attr, g as escape_html, i as derived, o as head, p as clsx, s as props_id, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { n as page } from "../../../../chunks/state.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { A as STAFF_PAGE_CLASS, M as STAFF_ROW_CLASS, N as STAFF_ROW_SELECTED_CLASS, a as BADGE_WARN_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, i as BADGE_SUCCESS_CLASS, j as STAFF_PANEL_CLASS, s as BANNER_SUCCESS_CLASS, t as BADGE_BASE_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../../chunks/ui-classes.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, r as sendNoContent } from "../../../../chunks/api-result.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../../chunks/division-label.js";
import { t as formatFinishTime } from "../../../../chunks/format-finish-time.js";
import { a as StaffDecisionBar, c as filterQueue, i as StaffSignedImage, l as StaffFilterBar, n as selectedHref, o as waitingDuration, r as StaffSplitView, s as divisionOptions, t as readSelected } from "../../../../chunks/staff-selection.js";
import { n as StaffStat, t as StaffStateMessage } from "../../../../chunks/StaffStateMessage.js";
import { t as StaffAuthGate } from "../../../../chunks/StaffAuthGate.js";
//#region src/lib/staff/StaffResultQueue.svelte
function StaffResultQueue($$renderer, $$props) {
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
		if (items.length === 0) $$renderer.push(`<!--[0--><p role="status" class="max-w-md text-sm text-ink-soft">No race results awaiting review.</p>`);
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
			if (visible().length === 0) $$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">No results match these filters.</p>`);
			else {
				$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-2"><!--[-->`);
				const each_array_1 = ensure_array_like(visible());
				for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
					let item = each_array_1[$$index_1];
					const isSelected = item.raceResultId === selectedId;
					$$renderer.push(`<li><button type="button"${attr("aria-current", isSelected ? "true" : void 0)}${attr_class(clsx(isSelected ? STAFF_ROW_SELECTED_CLASS : STAFF_ROW_CLASS))}><span class="font-medium">${escape_html(item.athleteName)}</span> <span class="text-sm text-ink-soft">${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</span> <dl class="mt-1 grid grid-cols-2 gap-2">`);
					StaffStat($$renderer, {
						label: "Finish time",
						value: formatFinishTime(item.finishTimeSeconds)
					});
					$$renderer.push(`<!----> `);
					StaffStat($$renderer, {
						label: "Division",
						value: divisionLabel(item.division)
					});
					$$renderer.push(`<!----> `);
					StaffStat($$renderer, {
						label: "Bib",
						value: item.bibNumber ?? "None"
					});
					$$renderer.push(`<!----> `);
					StaffStat($$renderer, {
						label: "Waiting",
						value: waitingDuration(item.submittedAt, now)
					});
					$$renderer.push(`<!----></dl> `);
					if (item.bibVerificationStatus !== "VERIFIED") $$renderer.push(`<!--[0--><span${attr_class(`${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS} self-start`)}>Bib not verified</span>`);
					else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--></button></li>`);
				}
				$$renderer.push(`<!--]--></ul>`);
			}
			$$renderer.push(`<!--]--></div>`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/staff/staff-result-api.ts
function jsonPost(body) {
	return {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body)
	};
}
function createStaffResultApi(baseUrl, authedFetch) {
	const resultPath = (raceResultId) => `${baseUrl}/staff/race-results/${encodeURIComponent(raceResultId)}`;
	return {
		listAwaitingReview() {
			return sendJson(authedFetch, `${baseUrl}/staff/race-results`, { method: "GET" });
		},
		getDetail(raceResultId) {
			return sendJson(authedFetch, resultPath(raceResultId), { method: "GET" });
		},
		approve(raceResultId, submittedAt) {
			return sendNoContent(authedFetch, `${resultPath(raceResultId)}/approve`, jsonPost({ submittedAt }));
		},
		reject(raceResultId, submittedAt, reason) {
			return sendNoContent(authedFetch, `${resultPath(raceResultId)}/reject`, jsonPost({
				submittedAt,
				reason
			}));
		}
	};
}
//#endregion
//#region src/lib/staff/authed-staff-result-api.ts
function authedStaffResultApi() {
	return createStaffResultApi("http://localhost:3000", createAuthedFetch({ session: staffSession }));
}
//#endregion
//#region src/lib/staff/staff-result-errors.ts
var MESSAGES = {
	race_result_not_found: "This race result could not be found.",
	result_not_pending: "This result was already reviewed by someone else.",
	result_changed: "The athlete resubmitted this result.",
	rejection_reason_required: "A reason is required to reject this result.",
	validation_failed: "Check the details and try again.",
	invalid_token: "Your session has expired. Sign in again.",
	not_authenticated: "Sign in again to continue.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
var STAFF_RESULT_STALE_CODES = /* @__PURE__ */ new Set([
	"race_result_not_found",
	"result_not_pending",
	"result_changed"
]);
function staffResultErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/staff/StaffResultReview.svelte
function StaffResultReview($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { item, api = authedStaffResultApi(), onReviewed, onStale } = $$props;
		let detail = null;
		let bibVerified = derived(() => item.bibVerificationStatus === "VERIFIED");
		let proofHref = derived(() => detail?.proofUrl != null && /^https:\/\//i.test(detail.proofUrl) ? detail.proofUrl : null);
		async function loadPhoto() {
			const result = await api.getDetail(item.raceResultId);
			if (!result.ok) return result;
			detail = result.value;
			return {
				ok: true,
				value: {
					url: result.value.photoUrl,
					expiresAt: result.value.photoUrlExpiresAt
				}
			};
		}
		$$renderer.push(`<div class="flex max-w-3xl flex-col gap-4"><header class="flex flex-col gap-1"><h2 class="text-lg font-semibold">${escape_html(item.athleteName)}</h2> <p class="text-sm text-ink-soft">${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</p></header> <dl role="group" aria-label="Result summary"${attr_class(`${STAFF_PANEL_CLASS} grid grid-cols-2 gap-3 sm:grid-cols-3`)}>`);
		StaffStat($$renderer, {
			label: "Claimed finish time",
			value: formatFinishTime(item.finishTimeSeconds)
		});
		$$renderer.push(`<!----> `);
		StaffStat($$renderer, {
			label: "Division",
			value: divisionLabel(item.division)
		});
		$$renderer.push(`<!----> `);
		StaffStat($$renderer, {
			label: "Bib number",
			value: item.bibNumber ?? "None"
		});
		$$renderer.push(`<!----></dl> <p>`);
		if (bibVerified()) $$renderer.push(`<!--[0--><span${attr_class(`${BADGE_BASE_CLASS} ${BADGE_SUCCESS_CLASS}`)}>Bib verified</span>`);
		else $$renderer.push(`<!--[-1--><span${attr_class(`${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}`)}>Bib not verified yet</span>`);
		$$renderer.push(`<!--]--></p> `);
		StaffSignedImage($$renderer, {
			load: loadPhoto,
			alt: `Finish photo for ${item.athleteName}`
		});
		$$renderer.push(`<!----> `);
		if (detail != null) {
			$$renderer.push(`<!--[0--><p class="text-sm">`);
			if (proofHref() != null) $$renderer.push(`<!--[0--><a${attr("href", proofHref())} target="_blank" rel="noopener noreferrer"${attr_class(clsx(LINK_CLASS))}>Open proof link</a>`);
			else if (detail.proofUrl == null) $$renderer.push(`<!--[1--><span class="text-ink-soft">No proof link provided.</span>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></p>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		StaffDecisionBar($$renderer, {
			resetKey: `${item.raceResultId}:${item.submittedAt}`,
			noun: "result",
			approve: () => api.approve(item.raceResultId, item.submittedAt),
			reject: (reason) => api.reject(item.raceResultId, item.submittedAt, reason),
			staleCodes: STAFF_RESULT_STALE_CODES,
			errorMessage: staffResultErrorMessage,
			onReviewed,
			onStale
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
//#region src/routes/staff/results/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedStaffResultApi();
		let items = null;
		let pendingTotal = 0;
		let selectedId = readSelected(page.url);
		let loadError = null;
		let loadStatus = "loading";
		let reviewNotice = null;
		let staleMessage = null;
		let queueItems = derived(() => items ?? []);
		let selected = derived(() => items?.find((entry) => entry.raceResultId === selectedId) ?? null);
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
					loadError = staffResultErrorMessage(result.code, result.status);
					loadStatus = "error";
				}
			} catch {
				loadError = staffResultErrorMessage("request_failed");
				loadStatus = "error";
			}
		}
		function select(raceResultId) {
			selectedId = raceResultId;
			goto(selectedHref(page.url, raceResultId), {
				replace: true,
				reset: false
			});
		}
		function handleSelect(raceResultId) {
			reviewNotice = null;
			staleMessage = null;
			select(raceResultId);
		}
		function handleReviewed(outcome) {
			reviewNotice = outcome === "approved" ? "Result approved." : "Result rejected.";
			staleMessage = null;
			select(null);
			loadQueue();
		}
		function handleStale(code) {
			reviewNotice = null;
			staleMessage = staffResultErrorMessage(code);
			select(null);
			loadQueue();
		}
		head("1b6y2tw", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Result review</title>`);
			});
		});
		StaffAuthGate($$renderer, {
			session: staffSession,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<div${attr_class(clsx(STAFF_PAGE_CLASS))}>`);
				PageHeader($$renderer, {
					eyebrow: "Staff",
					title: "Race result review queue",
					subtitle: "Finish times and photos awaiting review, oldest first."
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
						message: "Loading race results..."
					});
				} else if (items != null) {
					$$renderer.push("<!--[2-->");
					{
						function list($$renderer) {
							StaffResultQueue($$renderer, {
								items: queueItems(),
								pendingTotal,
								selectedId: selected()?.raceResultId ?? null,
								onSelect: handleSelect
							});
						}
						function detail($$renderer) {
							if (selected() != null) {
								$$renderer.push(`<!--[0--><!---->`);
								StaffResultReview($$renderer, {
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
							selectionKey: selected()?.raceResultId ?? null,
							listLabel: "Result review queue",
							detailLabel: "Result review",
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
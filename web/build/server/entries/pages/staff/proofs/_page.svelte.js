import { a as ensure_array_like, d as attr, f as clsx, i as derived, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, r as sendNoContent } from "../../../../chunks/api-result.js";
import { c as ERROR_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, h as PAGE_TITLE_CLASS, p as LABEL_CLASS, u as EYEBROW_DARK_CLASS, v as SECONDARY_BUTTON_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/auth-classes.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
import { t as StaffAuthGate } from "../../../../chunks/StaffAuthGate.js";
//#region src/lib/staff/staff-proof-errors.ts
var MESSAGES = {
	proof_not_found: "This proof could not be found.",
	proof_not_pending: "This proof was already reviewed by someone else.",
	proof_not_awaiting: "This sponsorship is no longer waiting for proof.",
	proof_media_changed: "The athlete submitted new media.",
	proof_review_conflict: "This proof was already reviewed by someone else.",
	validation_failed: "Check the details and try again.",
	rejection_reason_required: "A reason is required to reject this proof.",
	invalid_token: "Your session has expired. Sign in again.",
	not_authenticated: "Sign in again to continue.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
function staffProofErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/staff/StaffMediaViewer.svelte
function StaffMediaViewer($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { item, api } = $$props;
		$$renderer.push(`<div class="flex max-w-md flex-col gap-3">`);
		$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading media...</p>`);
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
//#region src/lib/staff/StaffProofQueue.svelte
function StaffProofQueue($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { items, pendingTotal, selectedAuctionId, onSelect, now = /* @__PURE__ */ new Date() } = $$props;
		const BYTES_PER_MB = 1048576;
		const MINUTE_MS = 6e4;
		const HOUR_MS = 36e5;
		const DAY_MS = 864e5;
		function waitingLabel(submittedAt) {
			const elapsedMs = Math.max(0, now.getTime() - new Date(submittedAt).getTime());
			if (elapsedMs < HOUR_MS) return `waiting ${Math.floor(elapsedMs / MINUTE_MS)}m`;
			if (elapsedMs < DAY_MS) return `waiting ${Math.floor(elapsedMs / HOUR_MS)}h`;
			return `waiting ${Math.floor(elapsedMs / DAY_MS)}d`;
		}
		function sizeLabel(sizeBytes) {
			return `${(sizeBytes / BYTES_PER_MB).toFixed(1)} MB`;
		}
		if (items.length === 0) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">No proofs awaiting review.</p>`);
		else {
			$$renderer.push("<!--[-1-->");
			if (pendingTotal > items.length) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">Showing ${escape_html(items.length)} of ${escape_html(pendingTotal)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <ul class="flex max-w-md flex-col gap-3"><!--[-->`);
			const each_array = ensure_array_like(items);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let item = each_array[$$index];
				const isSelected = item.auctionId === selectedAuctionId;
				$$renderer.push(`<li><button type="button"${attr("aria-current", isSelected ? "true" : void 0)}${attr_class(`flex w-full flex-col gap-1 rounded border p-3 text-left text-ink ${isSelected ? "border-ink bg-surface-muted" : "border-line bg-surface"}`)}><span class="font-medium">${escape_html(item.athleteName)}</span> <span class="text-sm text-ink-soft">${escape_html(BODY_ZONE_LABELS[item.zone])}, ${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</span> <span class="text-sm text-ink-soft">Bib ${escape_html(item.bibNumber ?? "no bib")}</span> <span class="text-sm text-ink-soft">${escape_html(item.mediaKind)} · ${escape_html(sizeLabel(item.sizeBytes))} · ${escape_html(waitingLabel(item.submittedAt))}</span> <span class="text-sm text-ink-soft">Deadline ${escape_html(formatRaceDate(item.proofDeadlineAt, "UTC"))}</span></button></li>`);
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/staff/staff-proof-api.ts
function jsonPost(body) {
	return {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body)
	};
}
function createStaffProofApi(baseUrl, authedFetch) {
	const auctionPath = (auctionId) => `${baseUrl}/staff/proofs/${encodeURIComponent(auctionId)}`;
	return {
		listAwaitingReview() {
			return sendJson(authedFetch, `${baseUrl}/staff/proofs/awaiting-review`, { method: "GET" });
		},
		getMediaUrl(auctionId) {
			return sendJson(authedFetch, `${auctionPath(auctionId)}/media-url`, { method: "GET" });
		},
		approve(auctionId, reviewedMediaKey) {
			return sendNoContent(authedFetch, `${auctionPath(auctionId)}/approve`, jsonPost({ reviewedMediaKey }));
		},
		reject(auctionId, reviewedMediaKey, reason) {
			return sendNoContent(authedFetch, `${auctionPath(auctionId)}/reject`, jsonPost({
				reviewedMediaKey,
				reason
			}));
		}
	};
}
//#endregion
//#region src/lib/staff/authed-staff-proof-api.ts
function authedStaffProofApi() {
	return createStaffProofApi("http://localhost:3000", createAuthedFetch({ session: staffSession }));
}
//#endregion
//#region src/lib/staff/StaffReviewActions.svelte
function StaffReviewActions($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { item, api = authedStaffProofApi(), onReviewed, onStale } = $$props;
		const REASON_MAX = 500;
		let reason = "";
		let pending = false;
		let trimmedReason = derived(() => reason.trim());
		let reasonError = derived(() => trimmedReason() === "" ? staffProofErrorMessage("rejection_reason_required") : trimmedReason().length > REASON_MAX ? staffProofErrorMessage("validation_failed") : null);
		$$renderer.push(`<div class="flex max-w-md flex-col gap-4"><div class="flex flex-wrap items-start gap-2"><button type="button"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", pending, true)}>${escape_html("Approve")}</button> <button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("disabled", reasonError() != null || pending, true)}>Reject</button></div> <div class="flex flex-col gap-1"><label for="staff-reject-reason"${attr_class(clsx(LABEL_CLASS))}>Reason for rejection</label> <textarea id="staff-reject-reason"${attr_class(clsx(INPUT_CLASS))}${attr("maxlength", REASON_MAX)}${attr("rows", 3)}${attr("aria-invalid", reasonError() != null)}${attr("aria-describedby", reasonError() != null ? "staff-reject-reason-error" : void 0)}>`);
		const $$body = escape_html(reason);
		if ($$body) $$renderer.push(`${$$body}`);
		$$renderer.push(`</textarea> `);
		if (reasonError() != null) $$renderer.push(`<!--[0--><p id="staff-reject-reason-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(reasonError())}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
//#region src/routes/staff/proofs/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedStaffProofApi();
		let items = null;
		let pendingTotal = 0;
		let selected = null;
		let loadError = null;
		let loadStatus = "loading";
		let reviewNotice = null;
		let staleMessage = null;
		async function loadQueue() {
			loadError = null;
			if (items == null) loadStatus = "loading";
			try {
				const result = await api.listAwaitingReview();
				if (result.ok) {
					items = result.value.items;
					pendingTotal = result.value.pendingTotal;
					selected = items.find((queueItem) => queueItem.auctionId === selected?.auctionId) ?? null;
					loadStatus = "loaded";
				} else {
					loadError = staffProofErrorMessage(result.code, result.status);
					loadStatus = "error";
				}
			} catch {
				loadError = staffProofErrorMessage("request_failed");
				loadStatus = "error";
			}
		}
		function selectById(auctionId) {
			reviewNotice = null;
			staleMessage = null;
			selected = items?.find((queueItem) => queueItem.auctionId === auctionId) ?? null;
		}
		function handleReviewed(outcome) {
			reviewNotice = outcome === "approved" ? "Approved." : "Rejected.";
			staleMessage = null;
			selected = null;
			loadQueue();
		}
		function handleStale(code) {
			reviewNotice = null;
			staleMessage = staffProofErrorMessage(code);
			selected = null;
			loadQueue();
		}
		head("1t0s5jt", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Proof review</title>`);
			});
		});
		StaffAuthGate($$renderer, {
			session: staffSession,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink"><header class="flex flex-wrap items-start justify-between gap-2"><div class="flex flex-col gap-1"><p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Staff</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Proof review queue</h1> <p class="max-w-md text-sm text-ink-soft">Sponsorship proofs awaiting review, oldest first.</p> <a class="text-sm text-ink underline" href="/staff/blocked-payouts">Blocked payouts</a></div> <button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Log out</button></header> `);
				if (loadError != null) $$renderer.push(`<!--[0--><p role="alert" class="text-sm text-danger">${escape_html(loadError)}</p> <button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Retry</button>`);
				else if (loadStatus === "loading") $$renderer.push(`<!--[1--><p role="status" class="text-sm text-ink-soft">Loading staff proof queue...</p>`);
				else if (items != null) {
					$$renderer.push("<!--[2-->");
					StaffProofQueue($$renderer, {
						items,
						pendingTotal,
						selectedAuctionId: selected?.auctionId ?? null,
						onSelect: selectById
					});
					$$renderer.push(`<!----> `);
					if (staleMessage != null) $$renderer.push(`<!--[0--><p role="alert" class="text-sm text-danger">${escape_html(staleMessage)}</p>`);
					else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--> `);
					if (reviewNotice != null) $$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">${escape_html(reviewNotice)}</p>`);
					else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--> `);
					if (selected != null) {
						$$renderer.push(`<!--[0--><!---->`);
						$$renderer.push(`<section class="flex flex-col gap-4">`);
						StaffMediaViewer($$renderer, {
							item: selected,
							api
						});
						$$renderer.push(`<!----> `);
						StaffReviewActions($$renderer, {
							item: selected,
							api,
							onReviewed: handleReviewed,
							onStale: handleStale
						});
						$$renderer.push(`<!----></section>`);
						$$renderer.push(`<!---->`);
					} else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]-->`);
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
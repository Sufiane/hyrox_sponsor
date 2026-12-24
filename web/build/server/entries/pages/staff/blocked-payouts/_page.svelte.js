import { a as ensure_array_like, d as attr, f as clsx, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, r as sendNoContent } from "../../../../chunks/api-result.js";
import { g as PRIMARY_BUTTON_CLASS, h as PAGE_TITLE_CLASS, u as EYEBROW_DARK_CLASS, v as SECONDARY_BUTTON_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/auth-classes.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as StaffAuthGate } from "../../../../chunks/StaffAuthGate.js";
//#region src/lib/staff/staff-blocked-payout-api.ts
function createStaffBlockedPayoutApi(baseUrl, authedFetch) {
	return {
		listBlocked() {
			return sendJson(authedFetch, `${baseUrl}/staff/blocked-payouts`, { method: "GET" });
		},
		nudge(raceEntryId) {
			return sendNoContent(authedFetch, `${baseUrl}/staff/blocked-payouts/${encodeURIComponent(raceEntryId)}/nudge`, { method: "POST" });
		}
	};
}
//#endregion
//#region src/lib/staff/authed-staff-blocked-payout-api.ts
function authedStaffBlockedPayoutApi() {
	return createStaffBlockedPayoutApi("http://localhost:3000", createAuthedFetch({ session: staffSession }));
}
//#endregion
//#region src/lib/staff/staff-blocked-payout-errors.ts
var MESSAGES = {
	blocked_payout_not_found: "This payout is no longer blocked.",
	athlete_banned: "This athlete is banned and cannot be emailed.",
	athlete_email_unverified: "This athlete has not verified their email and cannot be emailed.",
	nudge_too_soon: "This athlete was already nudged in the last 24 hours.",
	nudge_delivery_failed: "The email could not be delivered. Try again.",
	invalid_token: "Your session has expired. Sign in again.",
	not_authenticated: "Sign in again to continue.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
function staffBlockedPayoutErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/staff/StaffBlockedPayoutList.svelte
function StaffBlockedPayoutList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { items, total, api = authedStaffBlockedPayoutApi(), onChanged } = $$props;
		const REMINDER_CAP = 3;
		const STATUS_COPY = {
			NOT_STARTED: "Has not started payout setup.",
			INCOMPLETE: "Started payout setup but did not finish.",
			RESTRICTED: "Stripe restricted the payout account.",
			READY: "Payout account is ready."
		};
		let nudgingId = null;
		function plural(count, noun) {
			return `${count} ${noun}${count === 1 ? "" : "s"}`;
		}
		function reminderLabel(item) {
			if (item.remindersExhausted) return `Reminders exhausted (${item.remindersSent}/${REMINDER_CAP})`;
			return `${item.remindersSent}/${REMINDER_CAP} sent`;
		}
		function disabledReason(item) {
			if (item.canNudge) return null;
			if (item.isBanned) return "Banned athletes cannot be emailed.";
			return "Unverified email, cannot be emailed.";
		}
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (items.length === 0) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">No blocked payouts.</p>`);
		else {
			$$renderer.push("<!--[-1-->");
			if (total > items.length) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">Showing ${escape_html(items.length)} of ${escape_html(total)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <ul class="flex flex-col gap-3"><!--[-->`);
			const each_array = ensure_array_like(items);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let item = each_array[$$index];
				const reason = disabledReason(item);
				$$renderer.push(`<li class="flex flex-col gap-3 rounded border border-line bg-surface p-3 text-ink sm:flex-row sm:justify-between"><div class="flex min-w-0 flex-col gap-1"><span class="flex flex-wrap items-center gap-2"><span class="font-medium">${escape_html(item.athlete.name)}</span> `);
				if (item.isBanned) $$renderer.push(`<!--[0--><span class="rounded bg-danger-bg px-1.5 py-0.5 text-xs font-medium text-danger-ink">Banned</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (!item.emailVerified) $$renderer.push(`<!--[0--><span class="rounded bg-alert-bg px-1.5 py-0.5 text-xs font-medium text-alert-ink">Email unverified</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></span> <span class="text-sm break-all text-ink-soft">${escape_html(item.athlete.email)}</span> <span class="text-sm text-ink-soft">${escape_html(item.raceName)}</span> <span class="text-sm text-ink">${escape_html(STATUS_COPY[item.connectStatus])}</span> <span class="text-sm text-ink-soft">${escape_html(plural(item.waitingCount, "sponsorship"))} waiting</span> <span class="text-sm text-ink-soft">${escape_html(plural(item.daysWaiting, "day"))}</span> <span class="text-sm text-ink-soft">${escape_html(reminderLabel(item))}</span> <span class="text-sm text-ink-soft">${escape_html(item.lastStaffNudgeAt == null ? "Never nudged" : `Nudged ${formatRaceDate(item.lastStaffNudgeAt, "UTC")}`)}</span></div> <div class="flex flex-col items-start gap-1 sm:items-end"><button type="button"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", !item.canNudge || false, true)}${attr("aria-describedby", reason == null ? void 0 : `nudge-reason-${item.raceEntryId}`)}${attr("aria-label", `Nudge ${item.athlete.name}`)}>${escape_html(nudgingId === item.raceEntryId ? "Sending..." : "Nudge")}</button> `);
				if (reason != null) $$renderer.push(`<!--[0--><span${attr("id", `nudge-reason-${item.raceEntryId}`)} class="max-w-48 text-xs text-ink-soft sm:text-right">${escape_html(reason)}</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></div></li>`);
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/staff/blocked-payouts/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedStaffBlockedPayoutApi();
		let items = null;
		let total = 0;
		let loadError = null;
		let loadStatus = "loading";
		async function loadList() {
			loadError = null;
			if (items == null) loadStatus = "loading";
			try {
				const result = await api.listBlocked();
				if (result.ok) {
					items = result.value.items;
					total = result.value.total;
					loadStatus = "loaded";
				} else {
					loadError = staffBlockedPayoutErrorMessage(result.code, result.status);
					loadStatus = "error";
				}
			} catch {
				loadError = staffBlockedPayoutErrorMessage("request_failed");
				loadStatus = "error";
			}
		}
		head("g9gh9o", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Blocked payouts</title>`);
			});
		});
		StaffAuthGate($$renderer, {
			session: staffSession,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink"><header class="flex flex-wrap items-start justify-between gap-2"><div class="flex flex-col gap-1"><p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Staff</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Blocked payouts</h1> <p class="max-w-md text-sm text-ink-soft">Approved sponsorships that cannot be paid out yet, oldest first.</p> <a class="text-sm text-ink underline" href="/staff/proofs">Proof review queue</a></div> <button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Log out</button></header> `);
				if (loadError != null) $$renderer.push(`<!--[0--><p role="alert" class="text-sm text-danger">${escape_html(loadError)}</p> <button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Retry</button>`);
				else if (loadStatus === "loading") $$renderer.push(`<!--[1--><p role="status" class="text-sm text-ink-soft">Loading blocked payouts...</p>`);
				else if (items != null) {
					$$renderer.push("<!--[2-->");
					StaffBlockedPayoutList($$renderer, {
						items,
						total,
						api,
						onChanged: () => void loadList()
					});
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
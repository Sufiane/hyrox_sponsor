import { a as ensure_array_like, f as attr, g as escape_html, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { A as STAFF_PAGE_CLASS, P as STAFF_STAT_LABEL_CLASS, T as PRIMARY_BUTTON_CLASS, j as STAFF_PANEL_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/auth-classes.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, r as sendNoContent } from "../../../../chunks/api-result.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as formatDollars } from "../../../../chunks/format-dollars.js";
import { n as StaffStat, t as StaffStateMessage } from "../../../../chunks/StaffStateMessage.js";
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
		function daysLabel(days) {
			return `${days} day${days === 1 ? "" : "s"}`;
		}
		function reminderLabel(item) {
			if (item.remindersExhausted) return `Exhausted (${item.remindersSent}/${REMINDER_CAP})`;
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
		if (items.length === 0) {
			$$renderer.push("<!--[0-->");
			StaffStateMessage($$renderer, {
				variant: "empty",
				message: "No blocked payouts."
			});
		} else {
			$$renderer.push("<!--[-1-->");
			if (total > items.length) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">Showing ${escape_html(items.length)} of ${escape_html(total)}</p>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <ul class="flex flex-col gap-3"><!--[-->`);
			const each_array = ensure_array_like(items);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let item = each_array[$$index];
				const reason = disabledReason(item);
				$$renderer.push(`<li${attr_class(`${STAFF_PANEL_CLASS} flex flex-col gap-3 sm:flex-row sm:justify-between`)}><div class="flex min-w-0 flex-col gap-2"><span class="flex flex-wrap items-center gap-2"><span class="font-medium">${escape_html(item.athlete.name)}</span> `);
				if (item.isBanned) $$renderer.push(`<!--[0--><span class="rounded bg-danger-bg px-1.5 py-0.5 text-xs font-medium text-danger-ink">Banned</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (!item.emailVerified) $$renderer.push(`<!--[0--><span class="rounded bg-alert-bg px-1.5 py-0.5 text-xs font-medium text-alert-ink">Email unverified</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></span> <span class="text-sm break-all text-ink-soft">${escape_html(item.athlete.email)}</span> <span class="text-sm text-ink-soft">${escape_html(item.raceName)}</span> <dl class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">`);
				StaffStat($$renderer, {
					label: "Payout status",
					value: STATUS_COPY[item.connectStatus]
				});
				$$renderer.push(`<!----> `);
				StaffStat($$renderer, {
					label: "Waiting sponsorships",
					value: String(item.waitingCount)
				});
				$$renderer.push(`<!----> `);
				StaffStat($$renderer, {
					label: "Days waiting",
					value: daysLabel(item.daysWaiting)
				});
				$$renderer.push(`<!----> `);
				StaffStat($$renderer, {
					label: "Reminders sent",
					value: reminderLabel(item)
				});
				$$renderer.push(`<!----> `);
				if (item.amountAtRiskCents != null) {
					$$renderer.push("<!--[0-->");
					StaffStat($$renderer, {
						label: "Held (gross)",
						value: formatDollars(item.amountAtRiskCents)
					});
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></dl> <span${attr_class(clsx(STAFF_STAT_LABEL_CLASS))}>${escape_html(item.lastStaffNudgeAt == null ? "Never nudged" : `Nudged ${formatRaceDate(item.lastStaffNudgeAt, "UTC")}`)}</span></div> <div class="flex flex-col items-start gap-1 sm:items-end"><button type="button"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", !item.canNudge || false, true)}${attr("aria-describedby", reason == null ? void 0 : `nudge-reason-${item.raceEntryId}`)}${attr("aria-label", `Nudge ${item.athlete.name}`)}>${escape_html(nudgingId === item.raceEntryId ? "Sending..." : "Nudge")}</button> `);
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
				$$renderer.push(`<div${attr_class(clsx(STAFF_PAGE_CLASS))}>`);
				PageHeader($$renderer, {
					eyebrow: "Staff",
					title: "Blocked payouts",
					subtitle: "Approved sponsorships that cannot be paid out yet, oldest first."
				});
				$$renderer.push(`<!----> `);
				if (loadError != null) {
					$$renderer.push("<!--[0-->");
					StaffStateMessage($$renderer, {
						variant: "error",
						message: loadError,
						onRetry: () => void loadList()
					});
				} else if (loadStatus === "loading") {
					$$renderer.push("<!--[1-->");
					StaffStateMessage($$renderer, {
						variant: "loading",
						message: "Loading blocked payouts..."
					});
				} else if (items != null) {
					$$renderer.push("<!--[2-->");
					StaffBlockedPayoutList($$renderer, {
						items,
						total,
						api,
						onChanged: () => void loadList()
					});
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
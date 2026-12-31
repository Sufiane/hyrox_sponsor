import { g as escape_html, i as derived, l as stringify, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { T as PRIMARY_BUTTON_CLASS, c as BANNER_WARN_CLASS } from "../../../../chunks/ui-classes.js";
import { t as authedConnectApi } from "../../../../chunks/authed-connect-api.js";
import { t as PayoutCtaLink } from "../../../../chunks/PayoutCtaLink.js";
import "../../../../chunks/format-race-date.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as authedResultSubmitApi } from "../../../../chunks/authed-results-api.js";
//#region src/lib/connect/PayoutHoldsList.svelte
function PayoutHoldsList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api, onloaded } = $$props;
		const actionLabel = derived(() => null);
		const gateMessage = derived(() => null);
		if (gateMessage() != null) {
			$$renderer.push(`<!--[1--><div role="status"${attr_class(`flex max-w-md flex-col items-start gap-3 ${BANNER_WARN_CLASS}`)}><p>${escape_html(gateMessage())}</p> `);
			if (actionLabel() != null) {
				$$renderer.push("<!--[0-->");
				PayoutCtaLink($$renderer, { label: actionLabel() });
			} else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/account/entries/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		authedResultSubmitApi();
		const connectApi = authedConnectApi();
		function recordHolds(response) {
			response == null || Object.fromEntries(response.holds.map((hold) => [hold.raceEntryId, hold.kind]));
		}
		head("1d9mn6f", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>My race entries</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<div class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">`);
				PageHeader($$renderer, {
					eyebrow: "Your account",
					title: "My race entries",
					children: ($$renderer) => {
						$$renderer.push(`<!--[0--><a${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} inline-flex min-h-11 w-fit items-center no-underline`)} href="/account/entries/new">Add race</a>`);
						$$renderer.push(`<!--]--> `);
						PayoutHoldsList($$renderer, {
							api: connectApi,
							onloaded: recordHolds
						});
						$$renderer.push(`<!---->`);
					},
					$$slots: { default: true }
				});
				$$renderer.push(`<!----> `);
				$$renderer.push(`<!--[1--><p role="status" class="text-sm text-ink-soft">Loading your entries...</p>`);
				$$renderer.push(`<!--]--></div>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
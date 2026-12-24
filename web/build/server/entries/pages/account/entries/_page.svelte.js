import { f as clsx, i as derived, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as authedConnectApi } from "../../../../chunks/authed-connect-api.js";
import { h as PAGE_TITLE_CLASS, o as BANNER_WARN_CLASS, u as EYEBROW_DARK_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/payout-gate-copy.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import "../../../../chunks/format-race-date.js";
import { t as authedResultSubmitApi } from "../../../../chunks/authed-results-api.js";
//#endregion
//#region src/lib/connect/PayoutHoldsList.svelte
function PayoutHoldsList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api } = $$props;
		derived(() => null);
		const gateMessage = derived(() => null);
		if (gateMessage() != null) $$renderer.push(`<!--[1--><p role="status"${attr_class(`max-w-md ${BANNER_WARN_CLASS}`)}>${escape_html(gateMessage())} <a class="font-medium underline" href="/account/payouts">Go to payouts</a></p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/account/entries/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		authedResultSubmitApi();
		const connectApi = authedConnectApi();
		head("1d9mn6f", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>My race entries</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink"><header class="flex flex-col gap-1"><p class="text-sm"><a class="underline" href="/">Home</a></p> <p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Your account</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>My race entries</h1> `);
				PayoutHoldsList($$renderer, { api: connectApi });
				$$renderer.push(`<!----></header> `);
				$$renderer.push(`<!--[1--><p role="status" class="text-sm text-ink-soft">Loading your entries...</p>`);
				$$renderer.push(`<!--]--></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
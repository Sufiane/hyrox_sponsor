import { g as escape_html, i as derived, o as head } from "../../../../../chunks/server2.js";
import { t as onDestroy } from "../../../../../chunks/index-server.js";
import { t as session } from "../../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../../chunks/navigation.js";
import { n as page } from "../../../../../chunks/state.js";
import "../../../../../chunks/ui-classes.js";
import { t as AuthGate } from "../../../../../chunks/AuthGate.js";
import "../../../../../chunks/PageHeader.js";
import { t as authedResultSubmitApi } from "../../../../../chunks/authed-results-api.js";
import { r as authedVerificationApi } from "../../../../../chunks/authed-entry-api.js";
import { t as Breadcrumbs } from "../../../../../chunks/Breadcrumbs.js";
//#region src/routes/account/entries/[raceEntryId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		authedResultSubmitApi();
		authedVerificationApi();
		derived(() => page.params.raceEntryId ?? "");
		derived(() => []);
		derived(() => false);
		derived(() => false);
		derived(() => false);
		onDestroy(() => void 0);
		head("1a5tzno", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html("Race entry")}</title>`);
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
				}, { label: "Race entry" }] });
				$$renderer.push(`<!----> `);
				$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading your entry...</p>`);
				$$renderer.push(`<!--]--></div>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
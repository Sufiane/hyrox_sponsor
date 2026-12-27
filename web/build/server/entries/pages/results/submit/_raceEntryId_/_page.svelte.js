import { o as head } from "../../../../../chunks/server2.js";
import { t as session } from "../../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../../chunks/navigation.js";
import { n as page } from "../../../../../chunks/state.js";
import { v as INPUT_CLASS } from "../../../../../chunks/ui-classes.js";
import "../../../../../chunks/auth-classes.js";
import { t as AuthGate } from "../../../../../chunks/AuthGate.js";
import { t as PageHeader } from "../../../../../chunks/PageHeader.js";
import { t as authedResultSubmitApi } from "../../../../../chunks/authed-results-api.js";
import { t as Breadcrumbs } from "../../../../../chunks/Breadcrumbs.js";
//#region src/lib/results/ResultSubmitForm.svelte
function ResultSubmitForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { raceEntryId, api } = $$props;
		`${INPUT_CLASS}`;
		$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading your result...</p>`);
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/results/submit/[raceEntryId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedResultSubmitApi();
		head("7c7ca1", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Submit race result</title>`);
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
				}, { label: "Race result" }] });
				$$renderer.push(`<!----> `);
				PageHeader($$renderer, {
					eyebrow: "Your account",
					title: "Your race result",
					subtitle: "Enter your finish time and a photo of the finish clock. Staff review every result. Until then it shows as unverified."
				});
				$$renderer.push(`<!----> <!---->`);
				ResultSubmitForm($$renderer, {
					raceEntryId: page.params.raceEntryId ?? "",
					api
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
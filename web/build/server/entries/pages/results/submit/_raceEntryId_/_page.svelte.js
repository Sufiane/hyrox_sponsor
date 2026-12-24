import { f as clsx, o as head, t as attr_class } from "../../../../../chunks/server2.js";
import { t as session } from "../../../../../chunks/session.svelte.js";
import { t as page } from "../../../../../chunks/state.js";
import { n as goto } from "../../../../../chunks/navigation.js";
import { f as INPUT_CLASS, h as PAGE_TITLE_CLASS, u as EYEBROW_DARK_CLASS } from "../../../../../chunks/ui-classes.js";
import "../../../../../chunks/auth-classes.js";
import { t as AuthGate } from "../../../../../chunks/AuthGate.js";
import { t as authedResultSubmitApi } from "../../../../../chunks/authed-results-api.js";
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
				$$renderer.push(`<main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink"><header class="flex flex-col gap-1"><p class="text-sm"><a class="underline" href="/account/entries">My race entries</a></p> <p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Your account</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Your race result</h1> <p class="text-sm text-ink-soft">Enter your finish time and a photo of the finish clock. Staff review every result. Until then it shows as
        unverified.</p></header> <!---->`);
				ResultSubmitForm($$renderer, {
					raceEntryId: page.params.raceEntryId ?? "",
					api
				});
				$$renderer.push(`<!----></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
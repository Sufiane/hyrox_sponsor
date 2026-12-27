import { a as ensure_array_like, f as clsx, h as escape_html, o as head, t as attr_class } from "../../../chunks/server2.js";
import { b as LINK_CLASS, c as BANNER_WARN_CLASS } from "../../../chunks/ui-classes.js";
import { t as PageHeader } from "../../../chunks/PageHeader.js";
//#region src/lib/legal/privacy.ts
var PRIVACY_TITLE = "Privacy Policy";
var PRIVACY_DRAFT_NOTICE = "DRAFT - not legal advice. Placeholder pending legal review.";
var PRIVACY_PARAGRAPHS = ["A full privacy policy has not been published yet. This page is a placeholder so the link is not dead.", "Until the policy is published, see the Terms of Service for how the marketplace operates."];
//#endregion
//#region src/routes/privacy/+page.svelte
function _page($$renderer) {
	head("7ke6fz", $$renderer, ($$renderer) => {
		$$renderer.title(($$renderer) => {
			$$renderer.push(`<title>${escape_html(PRIVACY_TITLE)}</title>`);
		});
	});
	$$renderer.push(`<div class="mx-auto flex max-w-2xl flex-col gap-6 p-6 pb-16">`);
	PageHeader($$renderer, {
		eyebrow: "Legal",
		title: PRIVACY_TITLE
	});
	$$renderer.push(`<!----> <p role="note"${attr_class(clsx(BANNER_WARN_CLASS))}>${escape_html(PRIVACY_DRAFT_NOTICE)}</p> <!--[-->`);
	const each_array = ensure_array_like(PRIVACY_PARAGRAPHS);
	for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
		let paragraph = each_array[$$index];
		$$renderer.push(`<p class="text-base leading-relaxed text-ink">${escape_html(paragraph)}</p>`);
	}
	$$renderer.push(`<!--]--> <p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/terms">Read the Terms of Service</a></p></div>`);
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
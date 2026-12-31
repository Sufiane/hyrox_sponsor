import { f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../chunks/server2.js";
import { n as page } from "../../chunks/state.js";
import { E as PRIMARY_BUTTON_ON_DARK_CLASS, b as LINK_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS } from "../../chunks/ui-classes.js";
//#region src/routes/+error.svelte
function _error($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const status = derived(() => page.status);
		const notFound = derived(() => status() === 404);
		const serverFault = derived(() => status() >= 500);
		const heading = derived(() => notFound() ? "Page not found" : serverFault() ? "Something went wrong" : "We could not open that page");
		const detail = derived(() => notFound() ? "That page does not exist or has moved." : serverFault() ? "This is on our side, not yours. Try again in a moment." : page.error?.message ?? "Check the address and try again.");
		head("1j96wlh", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html(heading())} | Hyrox Sponsor</title>`);
			});
		});
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink"><section${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-3`)}${attr("role", serverFault() ? "alert" : void 0)}><p${attr_class(clsx(EYEBROW_CLASS))}>Error ${escape_html(status())}</p> <h1 class="text-3xl font-black tracking-tight uppercase">${escape_html(heading())}</h1> <p class="max-w-md text-sm text-white/80">${escape_html(detail())}</p> <p class="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2"><a${attr_class(`${stringify(PRIMARY_BUTTON_ON_DARK_CLASS)} inline-flex min-h-11 items-center`)} href="/">Go to home</a> <a${attr_class(`text-sm font-bold text-volt ${stringify(LINK_CLASS)}`)} href="/results">Browse races</a></p></section></div>`);
	});
}
//#endregion
export { _error as default };

//# sourceMappingURL=_error.svelte.js.map
import { a as ensure_array_like, c as stringify, d as attr, h as escape_html, t as attr_class } from "./server2.js";
import { b as LINK_CLASS } from "./ui-classes.js";
//#region src/lib/shell/Breadcrumbs.svelte
function Breadcrumbs($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { items } = $$props;
		$$renderer.push(`<nav aria-label="Breadcrumb" class="text-sm"><ol class="flex flex-wrap items-center gap-x-2 text-ink-soft"><!--[-->`);
		const each_array = ensure_array_like(items);
		for (let index = 0, $$length = each_array.length; index < $$length; index++) {
			let item = each_array[index];
			$$renderer.push(`<li class="flex items-center gap-x-2">`);
			if (index === items.length - 1 || item.href == null) $$renderer.push(`<!--[0--><span${attr("aria-current", index === items.length - 1 ? "page" : void 0)} class="font-medium text-ink">${escape_html(item.label)}</span>`);
			else $$renderer.push(`<!--[-1--><a${attr_class(`inline-flex min-h-11 items-center ${stringify(LINK_CLASS)}`)}${attr("href", item.href)}>${escape_html(item.label)}</a> <span aria-hidden="true">/</span>`);
			$$renderer.push(`<!--]--></li>`);
		}
		$$renderer.push(`<!--]--></ol></nav>`);
	});
}
//#endregion
export { Breadcrumbs as t };

//# sourceMappingURL=Breadcrumbs.js.map
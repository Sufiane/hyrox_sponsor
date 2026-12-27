import { f as clsx, h as escape_html, i as derived, t as attr_class } from "./server2.js";
import { C as PAGE_SUB_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, p as EYEBROW_DARK_CLASS, w as PAGE_TITLE_CLASS } from "./ui-classes.js";
//#region src/lib/shell/PageHeader.svelte
function PageHeader($$renderer, $$props) {
	let { eyebrow, title, subtitle, variant = "plain", children } = $$props;
	const hero = derived(() => variant === "hero");
	$$renderer.push(`<header${attr_class(clsx(hero() ? `${HERO_CLASS} flex flex-col gap-3` : "flex flex-col gap-1"))}><p${attr_class(clsx(hero() ? EYEBROW_CLASS : EYEBROW_DARK_CLASS))}>${escape_html(eyebrow)}</p> <h1${attr_class(clsx(hero() ? "text-2xl font-black tracking-tight uppercase" : PAGE_TITLE_CLASS))}>${escape_html(title)}</h1> `);
	if (subtitle != null) $$renderer.push(`<!--[0--><p${attr_class(clsx(hero() ? "text-sm text-white/80" : `max-w-md ${PAGE_SUB_CLASS}`))}>${escape_html(subtitle)}</p>`);
	else $$renderer.push("<!--[-1-->");
	$$renderer.push(`<!--]--> `);
	children?.($$renderer);
	$$renderer.push(`<!----></header>`);
}
//#endregion
export { PageHeader as t };

//# sourceMappingURL=PageHeader.js.map
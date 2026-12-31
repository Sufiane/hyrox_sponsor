import { g as escape_html, p as clsx, t as attr_class } from "./server2.js";
import { D as SECONDARY_BUTTON_CLASS, F as STAFF_STAT_VALUE_CLASS, P as STAFF_STAT_LABEL_CLASS, d as ERROR_CLASS } from "./ui-classes.js";
//#region src/lib/staff/kit/StaffStat.svelte
function StaffStat($$renderer, $$props) {
	let { label, value } = $$props;
	$$renderer.push(`<div class="flex flex-col"><dt${attr_class(clsx(STAFF_STAT_LABEL_CLASS))}>${escape_html(label)}</dt> <dd${attr_class(clsx(STAFF_STAT_VALUE_CLASS))}>${escape_html(value)}</dd></div>`);
}
//#endregion
//#region src/lib/staff/kit/StaffStateMessage.svelte
function StaffStateMessage($$renderer, $$props) {
	let { variant, message, onRetry } = $$props;
	if (variant === "error") {
		$$renderer.push(`<!--[0--><div class="flex flex-col items-start gap-2"><p role="alert"${attr_class(clsx(ERROR_CLASS))}>${escape_html(message)}</p> `);
		if (onRetry != null) $$renderer.push(`<!--[0--><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}>Retry</button>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div>`);
	} else $$renderer.push(`<!--[-1--><p role="status" class="max-w-md text-sm text-ink-soft">${escape_html(message)}</p>`);
	$$renderer.push(`<!--]-->`);
}
//#endregion
export { StaffStat as n, StaffStateMessage as t };

//# sourceMappingURL=StaffStateMessage.js.map
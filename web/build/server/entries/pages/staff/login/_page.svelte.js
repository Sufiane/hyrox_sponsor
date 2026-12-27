import { d as attr, f as clsx, h as escape_html, i as derived, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/navigation.js";
import { n as page } from "../../../../chunks/state.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import { T as PRIMARY_BUTTON_CLASS, d as ERROR_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/auth-classes.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as safeNext } from "../../../../chunks/safe-next.js";
//#region src/lib/staff/StaffLoginForm.svelte
function StaffLoginForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, onsuccess } = $$props;
		let email = "";
		let password = "";
		let fieldErrors = {};
		let pending = false;
		$$renderer.push(`<form class="flex w-full max-w-sm flex-col gap-4" novalidate=""><div class="flex flex-col gap-1"><label for="staff-login-email"${attr_class(clsx(LABEL_CLASS))}>Email</label> <input id="staff-login-email"${attr_class(clsx(INPUT_CLASS))} type="email" autocomplete="email"${attr("value", email)}${attr("aria-invalid", fieldErrors.email != null)}${attr("aria-describedby", fieldErrors.email != null ? "staff-login-email-error" : void 0)}/> `);
		if (fieldErrors.email != null) $$renderer.push(`<!--[0--><p id="staff-login-email-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.email)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="staff-login-password"${attr_class(clsx(LABEL_CLASS))}>Password</label> <input id="staff-login-password"${attr_class(clsx(INPUT_CLASS))} type="password" autocomplete="current-password"${attr("value", password)}${attr("aria-invalid", fieldErrors.password != null)}${attr("aria-describedby", fieldErrors.password != null ? "staff-login-password-error" : void 0)}/> `);
		if (fieldErrors.password != null) $$renderer.push(`<!--[0--><p id="staff-login-password-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.password)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button type="submit"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", pending, true)}>${escape_html("Sign in")}</button></form>`);
	});
}
//#endregion
//#region src/routes/staff/login/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		derived(() => safeNext(page.url.searchParams.get("next")));
		$$renderer.push(`<div class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink">`);
		PageHeader($$renderer, {
			variant: "hero",
			eyebrow: "Staff",
			title: "Staff sign in"
		});
		$$renderer.push(`<!----> `);
		StaffLoginForm($$renderer, { session: staffSession });
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
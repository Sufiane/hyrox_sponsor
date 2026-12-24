import { c as stringify, d as attr, f as clsx, i as derived, m as escape_html, t as attr_class } from "../../../../chunks/server2.js";
import { t as page } from "../../../../chunks/state.js";
import { t as staffSession } from "../../../../chunks/staff-session.svelte.js";
import "../../../../chunks/navigation.js";
import { c as ERROR_CLASS, d as HERO_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, l as EYEBROW_CLASS, p as LABEL_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/auth-classes.js";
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
		$$renderer.push(`<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Staff</p> <h1 class="text-xl font-black tracking-tight uppercase">Staff sign in</h1></header> `);
		StaffLoginForm($$renderer, { session: staffSession });
		$$renderer.push(`<!----></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
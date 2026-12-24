import { c as stringify, d as attr, f as clsx, i as derived, m as escape_html, t as attr_class } from "../../../chunks/server2.js";
import { t as session } from "../../../chunks/session.svelte.js";
import { t as page } from "../../../chunks/state.js";
import "../../../chunks/navigation.js";
import { c as ERROR_CLASS, d as HERO_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, l as EYEBROW_CLASS, m as LINK_CLASS, p as LABEL_CLASS } from "../../../chunks/ui-classes.js";
import "../../../chunks/auth-classes.js";
import { t as safeNext } from "../../../chunks/safe-next.js";
//#region src/lib/auth/LoginForm.svelte
function LoginForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, onsuccess } = $$props;
		let email = "";
		let password = "";
		let fieldErrors = {};
		let pending = false;
		$$renderer.push(`<form class="flex w-full max-w-sm flex-col gap-4" novalidate=""><div class="flex flex-col gap-1"><label for="login-email"${attr_class(clsx(LABEL_CLASS))}>Email</label> <input id="login-email"${attr_class(clsx(INPUT_CLASS))} type="email" autocomplete="email"${attr("value", email)}${attr("aria-invalid", fieldErrors.email != null)}${attr("aria-describedby", fieldErrors.email != null ? "login-email-error" : void 0)}/> `);
		if (fieldErrors.email != null) $$renderer.push(`<!--[0--><p id="login-email-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.email)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="login-password"${attr_class(clsx(LABEL_CLASS))}>Password</label> <input id="login-password"${attr_class(clsx(INPUT_CLASS))} type="password" autocomplete="current-password"${attr("value", password)}${attr("aria-invalid", fieldErrors.password != null)}${attr("aria-describedby", fieldErrors.password != null ? "login-password-error" : void 0)}/> `);
		if (fieldErrors.password != null) $$renderer.push(`<!--[0--><p id="login-password-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.password)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <button type="submit"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", pending, true)}>${escape_html("Sign in")}</button></form>`);
	});
}
//#endregion
//#region src/routes/login/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const next = derived(() => safeNext(page.url.searchParams.get("next")));
		$$renderer.push(`<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-xl font-black tracking-tight uppercase">Sign in</h1></header> `);
		LoginForm($$renderer, { session });
		$$renderer.push(`<!----> <p class="text-sm text-ink-soft">No account? <a${attr_class(clsx(LINK_CLASS))}${attr("href", `/signup?next=${encodeURIComponent(next())}`)}>Create one</a></p></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
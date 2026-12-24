import { c as stringify, d as attr, f as clsx, i as derived, m as escape_html, t as attr_class } from "../../../chunks/server2.js";
import { t as session } from "../../../chunks/session.svelte.js";
import { t as page } from "../../../chunks/state.js";
import "../../../chunks/navigation.js";
import { c as ERROR_CLASS, d as HERO_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, l as EYEBROW_CLASS, m as LINK_CLASS, p as LABEL_CLASS } from "../../../chunks/ui-classes.js";
import "../../../chunks/auth-classes.js";
import { t as safeNext } from "../../../chunks/safe-next.js";
//#region src/lib/auth/SignupForm.svelte
function SignupForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session } = $$props;
		let name = "";
		let email = "";
		let password = "";
		let confirmPassword = "";
		let adultAttested = false;
		let tosAccepted = false;
		let fieldErrors = {};
		let pending = false;
		derived(() => false);
		$$renderer.push(`<!--[-1--><form class="flex w-full max-w-sm flex-col gap-4" novalidate=""><div class="flex flex-col gap-1"><label for="signup-name"${attr_class(clsx(LABEL_CLASS))}>Name</label> <input id="signup-name"${attr_class(clsx(INPUT_CLASS))} type="text" autocomplete="name"${attr("value", name)}${attr("aria-invalid", fieldErrors.name != null)}${attr("aria-describedby", fieldErrors.name != null ? "signup-name-error" : void 0)}/> `);
		if (fieldErrors.name != null) $$renderer.push(`<!--[0--><p id="signup-name-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.name)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="signup-email"${attr_class(clsx(LABEL_CLASS))}>Email</label> <input id="signup-email"${attr_class(clsx(INPUT_CLASS))} type="email" autocomplete="email"${attr("value", email)}${attr("aria-invalid", fieldErrors.email != null)}${attr("aria-describedby", fieldErrors.email != null ? "signup-email-error" : void 0)}/> `);
		if (fieldErrors.email != null) $$renderer.push(`<!--[0--><p id="signup-email-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.email)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="signup-password"${attr_class(clsx(LABEL_CLASS))}>Password</label> <input id="signup-password"${attr_class(clsx(INPUT_CLASS))} type="password" autocomplete="new-password"${attr("value", password)}${attr("aria-invalid", fieldErrors.password != null)}${attr("aria-describedby", fieldErrors.password != null ? "signup-password-error" : "signup-password-hint")}/> <p id="signup-password-hint" class="text-xs text-ink-soft">10 to 128 characters.</p> `);
		if (fieldErrors.password != null) $$renderer.push(`<!--[0--><p id="signup-password-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.password)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label for="signup-confirm"${attr_class(clsx(LABEL_CLASS))}>Confirm password</label> <input id="signup-confirm"${attr_class(clsx(INPUT_CLASS))} type="password" autocomplete="new-password"${attr("value", confirmPassword)}${attr("aria-invalid", fieldErrors.confirmPassword != null)}${attr("aria-describedby", fieldErrors.confirmPassword != null ? "signup-confirm-error" : void 0)}/> `);
		if (fieldErrors.confirmPassword != null) $$renderer.push(`<!--[0--><p id="signup-confirm-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.confirmPassword)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label class="flex items-center gap-2 text-sm text-ink"><input type="checkbox" class="size-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"${attr("checked", adultAttested, true)}${attr("aria-invalid", fieldErrors.adultAttested != null)}${attr("aria-describedby", fieldErrors.adultAttested != null ? "signup-adult-error" : void 0)}/> I am 18 or older</label> `);
		if (fieldErrors.adultAttested != null) $$renderer.push(`<!--[0--><p id="signup-adult-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.adultAttested)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div class="flex flex-col gap-1"><label class="flex items-start gap-2 text-sm text-ink"><input type="checkbox" class="mt-0.5 size-4 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"${attr("checked", tosAccepted, true)}${attr("aria-invalid", fieldErrors.tosAccepted != null)}${attr("aria-describedby", fieldErrors.tosAccepted != null ? "signup-tos-error" : void 0)}/> <span>I agree to the <a class="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark" href="/terms" target="_blank" rel="noopener">Terms of Service</a></span></label> `);
		if (fieldErrors.tosAccepted != null) $$renderer.push(`<!--[0--><p id="signup-tos-error"${attr_class(clsx(ERROR_CLASS))}>${escape_html(fieldErrors.tosAccepted)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button type="submit"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", pending, true)}>${escape_html("Create account")}</button></form>`);
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/signup/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const next = derived(() => safeNext(page.url.searchParams.get("next")));
		$$renderer.push(`<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-xl font-black tracking-tight uppercase">Create account</h1></header> `);
		SignupForm($$renderer, { session });
		$$renderer.push(`<!----> <p class="text-sm text-ink-soft">Already have an account? <a${attr_class(clsx(LINK_CLASS))}${attr("href", `/login?next=${encodeURIComponent(next())}`)}>Sign in</a></p></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
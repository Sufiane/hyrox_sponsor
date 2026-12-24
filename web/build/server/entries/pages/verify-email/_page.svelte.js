import { c as stringify, d as attr, f as clsx, i as derived, m as escape_html, t as attr_class } from "../../../chunks/server2.js";
import { t as session } from "../../../chunks/session.svelte.js";
import { t as page } from "../../../chunks/state.js";
import { d as HERO_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, l as EYEBROW_CLASS, p as LABEL_CLASS } from "../../../chunks/ui-classes.js";
import "../../../chunks/auth-classes.js";
//#region src/lib/auth/VerifyEmailPanel.svelte
function VerifyEmailPanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, token } = $$props;
		let email = "";
		let resendPending = false;
		$$renderer.push("<!--[-1-->");
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <form class="flex w-full max-w-sm flex-col gap-4" novalidate=""><div class="flex flex-col gap-1"><label for="verify-email"${attr_class(clsx(LABEL_CLASS))}>Email</label> <input id="verify-email"${attr_class(clsx(INPUT_CLASS))} type="email" autocomplete="email"${attr("value", email)}/></div> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button type="submit"${attr_class(clsx(PRIMARY_BUTTON_CLASS))}${attr("disabled", resendPending, true)}>${escape_html("Resend verification email")}</button> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></form>`);
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/verify-email/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const token = derived(() => page.url.searchParams.get("token"));
		$$renderer.push(`<main class="mx-auto flex max-w-sm flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-xl font-black tracking-tight uppercase">Verify email</h1></header> `);
		VerifyEmailPanel($$renderer, {
			session,
			token: token()
		});
		$$renderer.push(`<!----></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
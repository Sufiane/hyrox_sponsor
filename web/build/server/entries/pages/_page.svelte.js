import { c as stringify, f as clsx, m as escape_html, t as attr_class } from "../../chunks/server2.js";
import { t as session } from "../../chunks/session.svelte.js";
import { n as goto } from "../../chunks/navigation.js";
import { t as authedConnectApi } from "../../chunks/authed-connect-api.js";
import { _ as PRIMARY_BUTTON_ON_DARK_CLASS, d as HERO_CLASS, l as EYEBROW_CLASS, m as LINK_CLASS, s as CARD_CLASS } from "../../chunks/ui-classes.js";
import { t as PayoutGateBanner } from "../../chunks/PayoutGateBanner.js";
import { t as LogoutButton } from "../../chunks/LogoutButton.js";
//#region src/routes/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const connectApi = authedConnectApi();
		$$renderer.push(`<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">`);
		if (session.status === "authenticated") {
			$$renderer.push(`<!--[0--><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-3`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-2xl font-black tracking-tight uppercase">${escape_html(session.athlete == null ? "Welcome" : `Welcome, ${session.athlete.name}`)}</h1></header> `);
			PayoutGateBanner($$renderer, {
				api: connectApi,
				context: "home"
			});
			$$renderer.push(`<!----> <div>`);
			LogoutButton($$renderer, {
				session,
				onloggedout: () => void goto("/")
			});
			$$renderer.push(`<!----></div> <nav aria-label="Account" class="grid gap-2 sm:grid-cols-2"><a${attr_class(clsx(CARD_CLASS))} href="/results">Race results</a> <a${attr_class(clsx(CARD_CLASS))} href="/account/profile">Profile</a> <a${attr_class(clsx(CARD_CLASS))} href="/account/entries">My race entries</a> <a${attr_class(clsx(CARD_CLASS))} href="/account/payouts">Payouts</a> <a${attr_class(clsx(CARD_CLASS))} href="/account/proofs">Sponsorship proof</a> <a${attr_class(clsx(CARD_CLASS))} href="/dev/body-map">Body map dev harness</a></nav>`);
		} else if (session.status === "anonymous") $$renderer.push(`<!--[1--><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-4`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-3xl font-black tracking-tight uppercase">Race results &amp; sponsorship</h1> <p class="flex flex-wrap items-center gap-3"><a${attr_class(clsx(PRIMARY_BUTTON_ON_DARK_CLASS))} href="/login">Sign in</a> <a${attr_class(`text-sm font-bold text-volt ${LINK_CLASS}`)} href="/signup">Create account</a></p></header> <p><a${attr_class(clsx(LINK_CLASS))} href="/results">Race results</a></p>`);
		else $$renderer.push(`<!--[-1--><p role="status" class="text-sm text-ink-soft">Checking session...</p>`);
		$$renderer.push(`<!--]--></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
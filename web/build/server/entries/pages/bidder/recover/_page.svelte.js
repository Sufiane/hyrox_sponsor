import { f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import { n as page } from "../../../../chunks/state.js";
import { T as PRIMARY_BUTTON_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS } from "../../../../chunks/ui-classes.js";
import { n as createBidderApi, t as createBidderTokenStore } from "../../../../chunks/bidder-token-store.js";
//#region src/lib/bidder/bidder-errors.ts
var MESSAGES = {
	email_invalid: "Enter a valid email address.",
	validation_failed: "Enter a valid email address.",
	bidder_token_required: "This email already has a saved card on another device. Use that device to continue.",
	bidder_stripe_customer_conflict: "Your payment profile is being set up. Wait a moment and try again.",
	setup_intent_not_succeeded: "Your card is still being confirmed. Try again in a moment.",
	card_not_saved: "We could not save this card. Try a different card.",
	stripe_unavailable: "Our payment provider is unavailable right now. Try again shortly.",
	bidder_recovery_link_invalid: "This link has expired or was already used. Request a new one.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
function bidderErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/bidder/BidderRecoverPanel.svelte
function BidderRecoverPanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const INVALID_CODE = "bidder_recovery_link_invalid";
		let { api, tokenStore, token } = $$props;
		const missingToken = derived(() => token == null || token === "");
		$$renderer.push(`<section class="flex flex-col gap-4" aria-live="polite">`);
		if (missingToken()) $$renderer.push(`<!--[0--><p class="text-sm text-danger-ink" role="alert">${escape_html(bidderErrorMessage(INVALID_CODE))}</p> <a class="self-start py-2 font-medium text-volt-dark underline" href="/bidder/bids">Request a new link</a>`);
		else $$renderer.push(`<!--[1--><p class="text-sm text-ink">Continue to sign in on this device with your emailed link.</p> <button${attr_class(`min-h-11 ${PRIMARY_BUTTON_CLASS}`)} type="button"${attr("disabled", false, true)}>${escape_html("Sign in on this device")}</button>`);
		$$renderer.push(`<!--]--> `);
		if (!missingToken() && false);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (!missingToken() && false);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (!missingToken() && false);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/routes/bidder/recover/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = createBidderApi("http://localhost:3000", fetch);
		const tokenStore = createBidderTokenStore(typeof sessionStorage === "undefined" ? null : sessionStorage, () => Date.now());
		const token = page.url.searchParams.get("token");
		head("1g029ia", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Sign in</title>`);
			});
			$$renderer.push(`<meta name="referrer" content="no-referrer"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Guest bidder</p> <h1 class="text-xl font-black tracking-tight uppercase">Sign in on this device</h1></header> `);
		BidderRecoverPanel($$renderer, {
			api,
			tokenStore,
			token
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
import { d as attr, f as clsx, h as escape_html, i as derived, t as attr_class } from "./server2.js";
import { t as onDestroy } from "./index-server.js";
import { T as PRIMARY_BUTTON_CLASS, v as INPUT_CLASS } from "./ui-classes.js";
import { n as createBidderApi, t as createBidderTokenStore } from "./bidder-token-store.js";
import { loadStripe } from "@stripe/stripe-js";
//#region src/lib/bidder/stripe-loader.ts
var FALLBACK_MESSAGE = "We could not save this card. Check the details and try again.";
function wrap(stripe) {
	return {
		createCardElement() {
			return stripe.elements().create("card");
		},
		async saveCard(card, clientSecret) {
			const created = await stripe.createPaymentMethod({
				type: "card",
				card
			});
			if (created.error != null || created.paymentMethod.card == null) return {
				ok: false,
				message: created.error?.message ?? FALLBACK_MESSAGE
			};
			const confirmed = await stripe.confirmCardSetup(clientSecret, { payment_method: created.paymentMethod.id });
			if (confirmed.error != null) return {
				ok: false,
				message: confirmed.error.message ?? FALLBACK_MESSAGE
			};
			return {
				ok: true,
				brand: created.paymentMethod.card.brand,
				last4: created.paymentMethod.card.last4
			};
		}
	};
}
async function loadClient(publishableKey) {
	const stripe = await loadStripe(publishableKey);
	if (stripe == null) throw new Error("stripe_load_failed");
	return wrap(stripe);
}
function createStripeLoader(publishableKey) {
	let pending = null;
	return async () => {
		if (publishableKey == null || publishableKey === "") return null;
		pending ??= loadClient(publishableKey).catch((error) => {
			pending = null;
			throw error;
		});
		return pending;
	};
}
//#endregion
//#region src/lib/bidder/bidder-session.ts
function createBrowserBidderSession() {
	const baseUrl = "http://localhost:3000";
	const storage = typeof sessionStorage === "undefined" ? null : sessionStorage;
	return {
		api: createBidderApi(baseUrl, fetch),
		tokenStore: createBidderTokenStore(storage, () => Date.now()),
		stripeLoader: createStripeLoader(void 0),
		baseUrl,
		storage
	};
}
//#endregion
//#region src/lib/bidder/GuestCardCapture.svelte
function GuestCardCapture($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api, stripeLoader, tokenStore, onsaved } = $$props;
		let email = "";
		let message = null;
		let sendingLink = false;
		let card = null;
		const showForm = derived(() => true);
		const cardVisible = derived(() => false);
		const showMessage = derived(() => false);
		function teardownCard() {
			card?.destroy();
			card = null;
		}
		onDestroy(() => {
			teardownCard();
		});
		$$renderer.push(`<section class="flex flex-col gap-4">`);
		if (showForm()) $$renderer.push(`<!--[0--><form class="flex flex-col gap-3"><label class="flex flex-col gap-1 text-sm">Email <input${attr_class(clsx(INPUT_CLASS))} type="email" autocomplete="email" required=""${attr("value", email)}${attr("disabled", sendingLink, true)}/></label> <button${attr_class(clsx(PRIMARY_BUTTON_CLASS))} type="submit"${attr("disabled", sendingLink, true)}>${escape_html("Continue")}</button></form>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <div${attr_class("flex flex-col gap-3", void 0, { "hidden": !cardVisible() })}><div class="rounded border border-line p-3" data-testid="card-element"></div> `);
		if (cardVisible()) $$renderer.push(`<!--[0--><button${attr_class(clsx(PRIMARY_BUTTON_CLASS))} type="button"${attr("disabled", false, true)}>${escape_html("Save card")}</button>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (showMessage()) $$renderer.push(`<!--[0--><p class="text-sm text-danger-ink" role="alert">${escape_html(message)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
export { createBrowserBidderSession as n, GuestCardCapture as t };

//# sourceMappingURL=GuestCardCapture.js.map
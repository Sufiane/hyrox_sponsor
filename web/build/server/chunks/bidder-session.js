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
export { createBrowserBidderSession as t };

//# sourceMappingURL=bidder-session.js.map
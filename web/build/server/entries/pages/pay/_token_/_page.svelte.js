import { f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { D as SECONDARY_BUTTON_CLASS, c as BANNER_WARN_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, o as BANNER_DANGER_CLASS } from "../../../../chunks/ui-classes.js";
import { n as sendJson } from "../../../../chunks/api-result.js";
import "../../../../chunks/body-zone-labels.js";
import "../../../../chunks/format-cents.js";
import "../../../../chunks/Countdown.js";
import { loadStripe } from "@stripe/stripe-js";
//#region src/lib/pay/payment-recovery-api.ts
function isRecoverySession(value) {
	if (typeof value !== "object" || value === null) return false;
	const record = value;
	return typeof record.amountCents === "number" && typeof record.zone === "string" && typeof record.raceName === "string" && typeof record.deadlineAt === "string" && typeof record.clientSecret === "string" && typeof record.paymentMethodId === "string";
}
function createPaymentRecoveryApi(baseUrl, fetchImpl) {
	return { async openSession(token) {
		const result = await sendJson(fetchImpl, `${baseUrl}/payment-recoveries/session`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ token }),
			referrerPolicy: "no-referrer",
			credentials: "omit",
			cache: "no-store"
		});
		if (!result.ok) return result;
		return isRecoverySession(result.value) ? {
			ok: true,
			value: result.value
		} : {
			ok: false,
			status: 502,
			code: "request_failed"
		};
	} };
}
//#endregion
//#region src/lib/pay/payment-recovery-copy.ts
var NOTICE_COPY = {
	loading: {
		heading: "Opening your payment",
		body: "One moment while we check your link."
	},
	submitted: {
		heading: "Payment submitted",
		body: "We are confirming it with your bank. A confirmation email follows within a few minutes. You can close this page."
	},
	closed: {
		heading: "This payment link is closed",
		body: "It may already be paid, have expired, or no longer be needed. If you already paid, a confirmation email is on its way. Nothing else to do."
	},
	expired: {
		heading: "Time to confirm has passed",
		body: "The window has closed. The sale moves to the next bidder and you will not be charged."
	},
	invalid: {
		heading: "This link does not work",
		body: "Open the link from your latest email again. If it still fails, the link may have expired."
	},
	busy: {
		heading: "Payment in progress",
		body: "Your bank is still processing a payment for this sale. Check back in a few minutes. You will get an email either way."
	},
	throttled: {
		heading: "Too many attempts",
		body: "Wait a minute, then try again."
	},
	retry: {
		heading: "We could not load this page",
		body: "Check your connection and try again."
	},
	unconfigured: {
		heading: "Card payments are not available",
		body: "Payment confirmation is not set up here. Try again later."
	}
};
//#endregion
//#region src/lib/pay/PaymentRecoveryPanel.svelte
function PaymentRecoveryPanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const ALERT_PHASES = [
			"failed",
			"invalid",
			"retry"
		];
		const CHECK_AGAIN_PHASES = ["expired", "busy"];
		const RETRY_PHASES = ["throttled", "retry"];
		let { token, api, confirmLoader, now = Date.now, timeZone } = $$props;
		let phase = "loading";
		const copy = derived(() => phase in NOTICE_COPY ? NOTICE_COPY[phase] : null);
		const title = derived(() => copy()?.heading ?? "Confirm your payment");
		const showDetails = derived(() => false);
		const isAlert = derived(() => ALERT_PHASES.includes(phase));
		$$renderer.push(`<section class="flex flex-col gap-4"${attr("aria-busy", true)}><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-3`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Payment</p> <h1 tabindex="-1" class="text-2xl leading-tight font-black sm:text-3xl">${escape_html(title())}</h1> `);
		if (showDetails() && false);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></header> `);
		if (showDetails() && false);
		else if (copy() != null) {
			$$renderer.push(`<!--[1--><div${attr_class(`${stringify(isAlert() ? BANNER_DANGER_CLASS : BANNER_WARN_CLASS)} flex flex-col gap-3 p-4`)}${attr("role", isAlert() ? "alert" : "status")}><p>${escape_html(copy().body)}</p></div> `);
			if (CHECK_AGAIN_PHASES.includes(phase) || RETRY_PHASES.includes(phase)) $$renderer.push(`<!--[0--><button${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11 w-full`)} type="button">${escape_html(CHECK_AGAIN_PHASES.includes(phase) ? "Check again" : "Try again")}</button>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> `);
			$$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/lib/pay/stripe-confirm.ts
var UNAVAILABLE = {
	ok: false,
	kind: "unavailable"
};
function mapResult(result) {
	if (result.error != null) {
		if (result.error.code === "payment_intent_authentication_failure") return {
			ok: false,
			kind: "authentication_failed"
		};
		if (result.error.code === "payment_intent_unexpected_state") return {
			ok: false,
			kind: "closed"
		};
		return result.error.type === "card_error" ? {
			ok: false,
			kind: "declined"
		} : UNAVAILABLE;
	}
	switch (result.paymentIntent.status) {
		case "succeeded":
		case "requires_capture": return {
			ok: true,
			status: "succeeded"
		};
		case "processing": return {
			ok: true,
			status: "processing"
		};
		default: return UNAVAILABLE;
	}
}
function wrap(stripe) {
	return { async confirm(clientSecret, paymentMethodId) {
		try {
			return mapResult(await stripe.confirmCardPayment(clientSecret, { payment_method: paymentMethodId }));
		} catch {
			return UNAVAILABLE;
		}
	} };
}
async function loadConfirmer(publishableKey) {
	const stripe = await loadStripe(publishableKey);
	if (stripe == null) throw new Error("stripe_load_failed");
	return wrap(stripe);
}
function createPaymentConfirmLoader(publishableKey) {
	let pending = null;
	return async () => {
		if (publishableKey == null || publishableKey === "") return null;
		pending ??= loadConfirmer(publishableKey).catch((error) => {
			pending = null;
			throw error;
		});
		return pending;
	};
}
//#endregion
//#region src/routes/pay/[token]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const api = createPaymentRecoveryApi("http://localhost:3000", fetch);
		const confirmLoader = createPaymentConfirmLoader(void 0);
		head("4qgidr", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Confirm your payment | Hyrox Sponsor</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex, nofollow, noarchive"/> <meta name="referrer" content="no-referrer"/>`);
		});
		$$renderer.push(`<div class="mx-auto w-full max-w-md p-4 sm:py-8"><!---->`);
		PaymentRecoveryPanel($$renderer, {
			token: data.token,
			api,
			confirmLoader
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
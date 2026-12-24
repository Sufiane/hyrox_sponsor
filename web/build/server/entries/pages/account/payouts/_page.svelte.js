import { a as ensure_array_like, f as clsx, i as derived, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { t as page } from "../../../../chunks/state.js";
import { n as goto, r as replaceState } from "../../../../chunks/navigation.js";
import { t as authedConnectApi } from "../../../../chunks/authed-connect-api.js";
import { h as PAGE_TITLE_CLASS, u as EYEBROW_DARK_CLASS } from "../../../../chunks/ui-classes.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
//#region src/lib/connect/connect-errors.ts
var MESSAGES = {
	athlete_banned: "This account is suspended.",
	athlete_not_adult: "You must be 18 or older to receive payouts.",
	athlete_not_found: "We could not find your athlete account. Sign in again.",
	connect_account_conflict: "Your payout account is being set up. Wait a moment and try again.",
	stripe_unavailable: "Our payment provider is unavailable right now. Try again shortly.",
	stripe_misconfigured: "Payouts are not available right now. Contact support.",
	stripe_request_rejected: "Our payment provider rejected the request. Contact support.",
	not_authenticated: "Sign in again to continue.",
	invalid_token: "Sign in again to continue.",
	request_failed: "We could not reach the server. Check your connection and try again.",
	invalid_onboarding_link: "We received an invalid setup link. Try again or contact support.",
	email_not_verified: "Verify your email address before setting up payouts."
};
function connectErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/connect/PayoutsPanel.svelte
function PayoutsPanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api, redirect, emailVerified = true, returned = false, refreshed = false, pollIntervalMs = 2e3, maxPolls = 5, onrefreshattempted } = $$props;
		let confirming = false;
		const dueLabels = derived(() => []);
		derived(() => confirming);
		$$renderer.push(`<section class="flex flex-col gap-4" aria-labelledby="payouts-heading"><h2 id="payouts-heading" class="text-base font-medium">Payout account</h2> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <p role="status" aria-live="polite" class="min-h-5 text-sm text-ink-soft">`);
		$$renderer.push(`<!--[3-->Loading payout status...`);
		$$renderer.push(`<!--]--></p> `);
		if (dueLabels().length > 0) {
			$$renderer.push(`<!--[0--><div class="text-sm text-ink-soft"><p id="requirements-heading" class="font-medium">Stripe still needs:</p> <ul class="mt-1 list-disc pl-5" aria-labelledby="requirements-heading"><!--[-->`);
			const each_array = ensure_array_like(dueLabels());
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let label = each_array[$$index];
				$$renderer.push(`<li>${escape_html(label)}</li>`);
			}
			$$renderer.push(`<!--]--></ul></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (!emailVerified) $$renderer.push(`<!--[0--><p role="alert" class="text-sm text-danger">${escape_html(connectErrorMessage("email_not_verified"))}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/routes/account/payouts/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedConnectApi();
		function redirect(url) {
			window.location.assign(url);
		}
		function stripRefreshParam() {
			const url = new URL(page.url.href);
			url.searchParams.delete("refresh");
			replaceState(`${url.pathname}${url.search}`, {});
		}
		head("1szgyc", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Payouts</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink"><header class="flex flex-col gap-1"><p class="text-sm"><a class="underline" href="/">Home</a></p> <p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Your account</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Payouts</h1> <p class="text-sm text-ink-soft">Connect a payout account with Stripe so you can be paid for sponsorships. Your auctions open only after payouts
        are set up.</p></header> `);
				PayoutsPanel($$renderer, {
					api,
					redirect,
					emailVerified: session.athlete?.emailVerified ?? true,
					onrefreshattempted: stripRefreshParam,
					returned: page.url.searchParams.get("return") === "1",
					refreshed: page.url.searchParams.get("refresh") === "1"
				});
				$$renderer.push(`<!----></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
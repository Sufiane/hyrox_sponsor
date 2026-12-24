import { i as derived, m as escape_html, t as attr_class } from "./server2.js";
import "./index-server.js";
import { o as BANNER_WARN_CLASS } from "./ui-classes.js";
import "./payout-gate-copy.js";
//#region src/lib/connect/PayoutGateBanner.svelte
function PayoutGateBanner($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api, context } = $$props;
		const message = derived(() => null);
		if (message() != null) $$renderer.push(`<!--[0--><p role="status"${attr_class(`max-w-md ${BANNER_WARN_CLASS}`)}>${escape_html(message())} <a class="font-medium underline" href="/account/payouts">Go to payouts</a></p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
export { PayoutGateBanner as t };

//# sourceMappingURL=PayoutGateBanner.js.map
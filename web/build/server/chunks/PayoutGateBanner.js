import { h as escape_html, i as derived, t as attr_class } from "./server2.js";
import "./index-server.js";
import { c as BANNER_WARN_CLASS } from "./ui-classes.js";
import { t as PayoutCtaLink } from "./PayoutCtaLink.js";
//#region src/lib/connect/PayoutGateBanner.svelte
function PayoutGateBanner($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api, context } = $$props;
		const message = derived(() => null);
		const actionLabel = derived(() => null);
		if (message() != null) {
			$$renderer.push(`<!--[0--><div role="status"${attr_class(`flex max-w-md flex-col items-start gap-3 ${BANNER_WARN_CLASS}`)}><p>${escape_html(message())}</p> `);
			if (actionLabel() != null) {
				$$renderer.push("<!--[0-->");
				PayoutCtaLink($$renderer, { label: actionLabel() });
			} else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
export { PayoutGateBanner as t };

//# sourceMappingURL=PayoutGateBanner.js.map
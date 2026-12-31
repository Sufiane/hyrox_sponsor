import { l as stringify, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import { f as EYEBROW_CLASS, g as HERO_CLASS } from "../../../../chunks/ui-classes.js";
import { t as createBrowserBidderSession } from "../../../../chunks/bidder-session.js";
import { t as GuestCardCapture } from "../../../../chunks/GuestCardCapture.js";
//#region src/routes/dev/card/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const { api, tokenStore, stripeLoader } = createBrowserBidderSession();
		head("33d4ev", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Card capture (dev)</title>`);
			});
		});
		$$renderer.push(`<div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Dev harness</p> <h1 class="text-xl font-black tracking-tight uppercase">Guest card capture</h1> <p class="text-sm text-white/80">Dev harness. Does not gate bidding.</p></header> `);
		GuestCardCapture($$renderer, {
			api,
			stripeLoader,
			tokenStore
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
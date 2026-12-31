import { f as attr, g as escape_html, i as derived, p as clsx, t as attr_class } from "./server2.js";
import { t as onDestroy } from "./index-server.js";
import { T as PRIMARY_BUTTON_CLASS, v as INPUT_CLASS } from "./ui-classes.js";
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
export { GuestCardCapture as t };

//# sourceMappingURL=GuestCardCapture.js.map
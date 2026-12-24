import { d as attr, f as clsx, t as attr_class } from "./server2.js";
import { v as SECONDARY_BUTTON_CLASS } from "./ui-classes.js";
import "./auth-classes.js";
//#region src/lib/auth/LogoutButton.svelte
function LogoutButton($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, onloggedout } = $$props;
		$$renderer.push(`<button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("disabled", false, true)}>Log out</button>`);
	});
}
//#endregion
export { LogoutButton as t };

//# sourceMappingURL=LogoutButton.js.map
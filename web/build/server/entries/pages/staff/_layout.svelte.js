import "../../../chunks/server2.js";
import "../../../chunks/index-server.js";
import "../../../chunks/staff-session.svelte.js";
//#region src/routes/staff/+layout.svelte
function _layout($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { children } = $$props;
		children($$renderer);
		$$renderer.push(`<!---->`);
	});
}
//#endregion
export { _layout as default };

//# sourceMappingURL=_layout.svelte.js.map
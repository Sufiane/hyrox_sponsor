import "./server2.js";
//#region src/lib/staff/StaffAuthGate.svelte
function StaffAuthGate($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, goto, children, loginPath = "/staff/login" } = $$props;
		if (session.status === "loading") $$renderer.push(`<!--[0--><p role="status" class="p-6 text-sm text-ink-soft">Checking session...</p>`);
		else if (session.status === "authenticated") {
			$$renderer.push("<!--[1-->");
			children($$renderer);
			$$renderer.push(`<!---->`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
export { StaffAuthGate as t };

//# sourceMappingURL=StaffAuthGate.js.map
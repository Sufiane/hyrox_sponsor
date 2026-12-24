import "./server2.js";
//#region src/lib/auth/AuthGate.svelte
function AuthGate($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, goto, children, loginPath = "/login" } = $$props;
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
export { AuthGate as t };

//# sourceMappingURL=AuthGate.js.map
import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, p as clsx, t as attr_class } from "../../chunks/server2.js";
import "../../chunks/index-server.js";
import { t as session } from "../../chunks/session.svelte.js";
import { n as goto } from "../../chunks/navigation.js";
import { n as page } from "../../chunks/state.js";
import { t as staffSession } from "../../chunks/staff-session.svelte.js";
import { n as isRecoveryPath } from "../../chunks/recovery-headers.js";
import { D as SECONDARY_BUTTON_CLASS, S as NAV_LINK_CLASS, b as LINK_CLASS, h as FOCUS_RING_ON_DARK_CLASS, x as NAV_CTA_CLASS } from "../../chunks/ui-classes.js";
import "../../chunks/auth-classes.js";
//#region src/lib/shell/nav-model.ts
var PUBLIC_LINKS = [
	{
		href: "/results",
		label: "Races",
		excludePrefixes: ["/results/submit"]
	},
	{
		href: "/auctions",
		label: "Auctions"
	},
	{
		href: "/athletes",
		label: "Athletes"
	},
	{
		href: "/bidder/bids",
		label: "My bids"
	}
];
var ATHLETE_LINKS = [
	{
		href: "/account/entries",
		label: "My entries",
		extraPrefixes: ["/results/submit"]
	},
	{
		href: "/account/payouts",
		label: "Payouts"
	},
	{
		href: "/account/proofs",
		label: "Proofs"
	},
	{
		href: "/account/floor-prices",
		label: "Floor prices"
	},
	{
		href: "/account/profile",
		label: "Profile"
	}
];
var ANON_LINKS = [{
	href: "/login",
	label: "Log in"
}, {
	href: "/signup",
	label: "Sign up",
	emphasis: true
}];
var STAFF_LINKS = [
	{
		href: "/staff/proofs",
		label: "Proofs"
	},
	{
		href: "/staff/bibs",
		label: "Bibs"
	},
	{
		href: "/staff/results",
		label: "Results"
	},
	{
		href: "/staff/blocked-payouts",
		label: "Blocked payouts"
	}
];
var STAFF_LOGIN_PATH = "/staff/login";
function isStaffPath(pathname) {
	return pathname === "/staff" || pathname.startsWith("/staff/");
}
function resolveNavMode(pathname, athleteStatus, staffStatus) {
	if (isStaffPath(pathname)) return pathname !== STAFF_LOGIN_PATH && staffStatus !== "anonymous" ? "staff" : "minimal";
	if (isRecoveryPath(pathname)) return "minimal";
	if (athleteStatus === "authenticated") return "athlete";
	return athleteStatus === "anonymous" ? "anon" : "pending";
}
function navGroups(mode) {
	switch (mode) {
		case "anon": return [PUBLIC_LINKS, ANON_LINKS];
		case "athlete": return [PUBLIC_LINKS, ATHLETE_LINKS];
		case "staff": return [STAFF_LINKS];
		case "pending": return [PUBLIC_LINKS];
		case "minimal": return [];
	}
}
function matchesPrefix(pathname, prefix) {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
function isActive(pathname, link) {
	if (link.excludePrefixes?.some((prefix) => matchesPrefix(pathname, prefix))) return false;
	return [link.href, ...link.extraPrefixes ?? []].some((prefix) => matchesPrefix(pathname, prefix));
}
function homeHref(mode) {
	return mode === "staff" ? "/staff/proofs" : "/";
}
//#endregion
//#region src/lib/shell/SiteFooter.svelte
function SiteFooter($$renderer) {
	$$renderer.push(`<footer class="border-t border-line bg-surface-muted text-ink"><div class="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"><nav aria-label="Legal"><ul class="flex gap-x-6"><li><a${attr_class(`inline-flex min-h-11 items-center ${stringify(LINK_CLASS)}`)} href="/terms">Terms</a></li> <li><a${attr_class(`inline-flex min-h-11 items-center ${stringify(LINK_CLASS)}`)} href="/privacy">Privacy</a></li></ul></nav> <p class="max-w-md text-xs text-ink-soft">Hyrox Sponsor is an independent marketplace and is not affiliated with HYROX or its organisers.</p></div></footer>`);
}
//#endregion
//#region src/lib/auth/LogoutButton.svelte
function LogoutButton($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { session, onloggedout, class: className = "" } = $$props;
		$$renderer.push(`<button type="button"${attr_class(`${SECONDARY_BUTTON_CLASS} ${className}`)}${attr("disabled", false, true)}>Log out</button>`);
	});
}
//#endregion
//#region src/lib/shell/SiteHeader.svelte
function SiteHeader($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { mode, pathname, session, staffSession, goto } = $$props;
		let open = false;
		const groups = derived(() => navGroups(mode));
		const hasMenu = derived(() => groups().length > 0);
		function linkClass(link) {
			return link.emphasis === true ? NAV_CTA_CLASS : NAV_LINK_CLASS;
		}
		$$renderer.push(`<header class="bg-pitch text-white"><div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6"><a${attr_class(`inline-flex min-h-11 items-center text-base font-black tracking-tight uppercase ${stringify(FOCUS_RING_ON_DARK_CLASS)}`)}${attr("href", homeHref(mode))}>Hyrox <span class="ml-1 text-volt">Sponsor</span> `);
		if (mode === "staff") $$renderer.push(`<!--[0--><span class="ml-2 rounded bg-carbon px-2 py-0.5 text-xs tracking-widest text-white">Staff</span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></a> `);
		if (hasMenu()) {
			$$renderer.push(`<!--[0--><button type="button"${attr_class(`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded border border-white/40 px-3 text-sm font-bold uppercase md:hidden ${stringify(FOCUS_RING_ON_DARK_CLASS)}`)}${attr("aria-expanded", open)} aria-controls="site-nav"><svg aria-hidden="true" viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">`);
			$$renderer.push(`<!--[-1--><path d="M4 7h16M4 12h16M4 17h16"></path>`);
			$$renderer.push(`<!--]--></svg> Menu</button> <nav id="site-nav"${attr("aria-label", mode === "staff" ? "Staff" : "Main")}${attr_class(`hidden w-full flex-col pb-3 md:flex md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-x-1 md:pb-0`)}><!--[-->`);
			const each_array = ensure_array_like(groups());
			for (let index = 0, $$length = each_array.length; index < $$length; index++) {
				let group = each_array[index];
				$$renderer.push(`<ul${attr_class(`flex flex-col md:flex-row md:items-center md:gap-x-1 ${index > 0 ? "mt-2 border-t border-white/20 pt-2 md:mt-0 md:ml-2 md:border-t-0 md:border-l md:pt-0 md:pl-3" : ""}`)}><!--[-->`);
				const each_array_1 = ensure_array_like(group);
				for (let $$index = 0, $$length = each_array_1.length; $$index < $$length; $$index++) {
					let link = each_array_1[$$index];
					$$renderer.push(`<li><a${attr_class(clsx(linkClass(link)))}${attr("href", link.href)}${attr("aria-current", isActive(pathname, link) ? "page" : void 0)}>${escape_html(link.label)}</a></li>`);
				}
				$$renderer.push(`<!--]--></ul>`);
			}
			$$renderer.push(`<!--]--> `);
			if (mode === "athlete") {
				$$renderer.push(`<!--[0--><div class="mt-2 flex items-center gap-3 border-t border-white/20 px-3 pt-3 md:mt-0 md:ml-2 md:border-t-0 md:pt-0">`);
				if (session.athlete != null) $$renderer.push(`<!--[0--><span class="text-sm text-white/80">${escape_html(session.athlete.name)}</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				LogoutButton($$renderer, {
					session,
					class: "min-h-11",
					onloggedout: () => void goto("/")
				});
				$$renderer.push(`<!----></div>`);
			} else if (mode === "staff") {
				$$renderer.push(`<!--[1--><div class="mt-2 flex items-center gap-3 border-t border-white/20 px-3 pt-3 md:mt-0 md:ml-2 md:border-t-0 md:pt-0">`);
				if (staffSession.staff != null) $$renderer.push(`<!--[0--><span class="text-sm text-white/80">${escape_html(staffSession.staff.name)}</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> <button type="button"${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11`)}>Log out</button></div>`);
			} else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></nav>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div></header>`);
	});
}
//#endregion
//#region src/lib/shell/AppShell.svelte
function AppShell($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { children } = $$props;
		const pathname = derived(() => page.url.pathname);
		const mode = derived(() => resolveNavMode(pathname(), session.status, staffSession.status));
		$$renderer.push(`<div class="flex min-h-screen flex-col"><a href="#main-content" class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-volt focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-pitch focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch">Skip to main content</a> `);
		SiteHeader($$renderer, {
			mode: mode(),
			pathname: pathname(),
			session,
			staffSession,
			goto
		});
		$$renderer.push(`<!----> <main id="main-content" tabindex="-1" class="flex-1 focus:outline-none">`);
		children($$renderer);
		$$renderer.push(`<!----></main> `);
		SiteFooter($$renderer, {});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
//#region src/routes/+layout.svelte
function _layout($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { children } = $$props;
		AppShell($$renderer, {
			children: ($$renderer) => {
				children($$renderer);
				$$renderer.push(`<!---->`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _layout as default };

//# sourceMappingURL=_layout.svelte.js.map
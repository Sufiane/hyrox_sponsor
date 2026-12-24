import { a as ensure_array_like, d as attr, f as clsx, m as escape_html, o as head, t as attr_class } from "../../../chunks/server2.js";
import { g as PRIMARY_BUTTON_CLASS, o as BANNER_WARN_CLASS } from "../../../chunks/ui-classes.js";
import "../../../chunks/auth-classes.js";
//#region ../shared/src/tos-version.ts
var TOS_VERSION = "2026-12-03-draft";
//#endregion
//#region src/lib/legal/terms.ts
var TOS_TITLE = "Terms of Service";
var TOS_DRAFT_NOTICE = "DRAFT - not legal advice. Placeholder terms pending review.";
var TOS_SECTIONS = [
	{
		id: "about",
		heading: "About the service",
		paragraphs: ["This site is a marketplace that connects athletes who offer body-zone sponsorship space with sponsors who bid for it.", "By using the site or creating an account you agree to these terms."]
	},
	{
		id: "eligibility",
		heading: "Eligibility",
		paragraphs: ["You must be 18 or older to create an account. Creating an account is your attestation that you meet this requirement.", "We may remove accounts that belong to minors."]
	},
	{
		id: "accounts",
		heading: "Your account",
		paragraphs: ["Give accurate information and keep your credentials secret. One person per account.", "You are responsible for all activity on your account."]
	},
	{
		id: "trademark",
		heading: "HYROX trademark",
		paragraphs: ["This platform is independent. It is not affiliated with, endorsed or sponsored by HYROX or its organisers.", "HYROX is a trademark of its owner and is used here only to identify events."]
	},
	{
		id: "auctions",
		heading: "Auctions",
		paragraphs: ["Athletes list body zones (for example chest or forearm) for a race with a floor price. Sponsors bid in a time-limited auction, and the highest valid bid at close wins.", "A sale only grants the right to display the sponsor during the stated race, subject to event rules."]
	},
	{
		id: "bids",
		heading: "Bids",
		paragraphs: [
			"A bid is a binding offer. It cannot be withdrawn once placed, except as the platform allows.",
			"The winning bidder must pay.",
			"A bid stays binding until the auction is settled. If the winning bid cannot be paid, the spot may be awarded to the next highest bidder who agreed to this clause at bidding time, and that bidder is charged the amount of their own bid on their saved card."
		]
	},
	{
		id: "payments",
		heading: "Payments and escrow",
		paragraphs: ["Payments are processed through a third-party processor and held in escrow until proof of sponsorship is accepted.", "Refunds are described at checkout and apply where sponsorship is not delivered. Processor fees and taxes may apply."]
	},
	{
		id: "obligations",
		heading: "Athlete and sponsor obligations",
		paragraphs: ["Athletes must display the sponsor as agreed and submit proof. Sponsors must supply lawful content.", "The platform may reject proof, issue strikes or ban accounts for breaches."]
	},
	{
		id: "disputes",
		heading: "Disputes",
		paragraphs: ["Raise disputes through the platform within the stated period. The platform may review proof and decide the escrow outcome.", "Governing law and venue are to be set."]
	},
	{
		id: "liability",
		heading: "Liability",
		paragraphs: ["The service is provided as is. To the extent permitted by law, we are not liable for race outcomes, injury, event rule decisions by organisers, or indirect losses.", "Nothing here excludes liability that cannot be excluded."]
	},
	{
		id: "changes",
		heading: "Changes to these terms",
		paragraphs: ["These terms may change. The version in force is shown on this page.", "Continued use after notice of a change means you accept it."]
	},
	{
		id: "contact",
		heading: "Contact",
		paragraphs: ["[contact email to be set]"]
	}
];
//#endregion
//#region src/routes/terms/+page.svelte
function _page($$renderer) {
	head("1e0rsuc", $$renderer, ($$renderer) => {
		$$renderer.title(($$renderer) => {
			$$renderer.push(`<title>${escape_html(TOS_TITLE)}</title>`);
		});
	});
	$$renderer.push(`<main class="mx-auto flex max-w-2xl flex-col gap-8 p-6 pb-16"><header class="flex flex-col gap-3"><h1 class="text-2xl font-semibold text-ink">${escape_html(TOS_TITLE)}</h1> <p class="text-sm text-ink-soft">Version <span class="font-mono">${escape_html(TOS_VERSION)}</span></p> `);
	$$renderer.push(`<!--[0--><p role="note"${attr_class(clsx(BANNER_WARN_CLASS))}>${escape_html(TOS_DRAFT_NOTICE)}</p>`);
	$$renderer.push(`<!--]--></header> <nav aria-label="Contents" class="flex flex-col gap-2"><p class="text-sm font-medium text-ink">Contents</p> <ol class="list-decimal space-y-1 pl-5 text-sm text-ink-soft marker:text-ink-soft"><!--[-->`);
	const each_array = ensure_array_like(TOS_SECTIONS);
	for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
		let section = each_array[$$index];
		$$renderer.push(`<li><a class="underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"${attr("href", `#${section.id}`)}>${escape_html(section.heading)}</a></li>`);
	}
	$$renderer.push(`<!--]--></ol></nav> <div class="flex flex-col gap-8"><!--[-->`);
	const each_array_1 = ensure_array_like(TOS_SECTIONS);
	for (let index = 0, $$length = each_array_1.length; index < $$length; index++) {
		let section = each_array_1[index];
		$$renderer.push(`<section${attr("id", section.id)}${attr("aria-labelledby", `${section.id}-heading`)} class="flex scroll-mt-6 flex-col gap-2"><h2${attr("id", `${section.id}-heading`)} class="text-lg font-semibold text-ink">${escape_html(index + 1)}. ${escape_html(section.heading)}</h2> <!--[-->`);
		const each_array_2 = ensure_array_like(section.paragraphs);
		for (let $$index_1 = 0, $$length = each_array_2.length; $$index_1 < $$length; $$index_1++) {
			let paragraph = each_array_2[$$index_1];
			$$renderer.push(`<p class="text-base leading-relaxed text-ink">${escape_html(paragraph)}</p>`);
		}
		$$renderer.push(`<!--]--></section>`);
	}
	$$renderer.push(`<!--]--></div> <footer class="border-t border-line pt-6"><a${attr_class(`inline-block no-underline ${PRIMARY_BUTTON_CLASS}`)} href="/signup">Back to create account</a></footer></main>`);
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map
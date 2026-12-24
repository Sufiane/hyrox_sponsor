//#region src/lib/ui/ui-classes.ts
var FOCUS_RING_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark";
var FOCUS_RING_ON_DARK_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt";
var INPUT_CLASS = `rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink aria-[invalid=true]:border-danger ${FOCUS_RING_CLASS}`;
var LABEL_CLASS = "text-sm font-medium text-ink";
var ERROR_CLASS = "text-sm text-danger";
var PRIMARY_BUTTON_CLASS = `rounded bg-pitch px-3 py-2 text-sm font-bold text-volt disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;
var PRIMARY_BUTTON_ON_DARK_CLASS = `rounded bg-volt px-3 py-2 text-sm font-bold text-pitch disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_ON_DARK_CLASS}`;
var SECONDARY_BUTTON_CLASS = `rounded border border-line-strong bg-surface px-3 py-1 text-sm font-medium text-ink disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;
var SELECTED_CHIP_CLASS = "min-h-8 rounded-full bg-pitch px-4 py-1 text-sm font-bold text-volt empty:hidden";
var LINK_CLASS = `underline underline-offset-2 hover:text-volt-dark ${FOCUS_RING_CLASS}`;
var BADGE_BASE_CLASS = "rounded px-2 py-0.5 text-sm font-medium";
var BADGE_NEUTRAL_CLASS = "bg-surface-muted text-ink";
var BADGE_WARN_CLASS = "bg-alert-bg text-alert-ink";
var BADGE_DANGER_CLASS = "bg-danger-bg text-danger-ink";
var BADGE_SUCCESS_CLASS = "bg-success-bg text-success-ink";
var CARD_CLASS = "rounded border border-line bg-surface p-4 text-ink";
var STAT_TILE_CLASS = "border-2 border-ink bg-surface p-3 text-ink shadow-hard sm:p-5";
var BANNER_WARN_CLASS = "rounded border border-alert-line bg-alert-bg px-3 py-2 text-sm text-alert-ink";
var HERO_CLASS = "bg-pitch px-5 py-8 text-white sm:px-8";
var EYEBROW_CLASS = "text-xs font-bold uppercase tracking-[0.25em] text-volt";
var EYEBROW_DARK_CLASS = "text-xs font-bold uppercase tracking-[0.25em] text-volt-dark";
var PAGE_TITLE_CLASS = "text-lg font-semibold text-ink";
//#endregion
export { PRIMARY_BUTTON_ON_DARK_CLASS as _, BADGE_WARN_CLASS as a, STAT_TILE_CLASS as b, ERROR_CLASS as c, HERO_CLASS as d, INPUT_CLASS as f, PRIMARY_BUTTON_CLASS as g, PAGE_TITLE_CLASS as h, BADGE_SUCCESS_CLASS as i, EYEBROW_CLASS as l, LINK_CLASS as m, BADGE_DANGER_CLASS as n, BANNER_WARN_CLASS as o, LABEL_CLASS as p, BADGE_NEUTRAL_CLASS as r, CARD_CLASS as s, BADGE_BASE_CLASS as t, EYEBROW_DARK_CLASS as u, SECONDARY_BUTTON_CLASS as v, SELECTED_CHIP_CLASS as y };

//# sourceMappingURL=ui-classes.js.map
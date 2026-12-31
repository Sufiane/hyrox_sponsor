//#region src/lib/ui/ui-classes.ts
var FOCUS_RING_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark";
var FOCUS_RING_ON_DARK_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt";
var INPUT_CLASS = `rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink aria-[invalid=true]:border-danger ${FOCUS_RING_CLASS}`;
var LABEL_CLASS = "text-sm font-medium text-ink";
var HINT_CLASS = "text-xs text-ink-soft";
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
var CARD_BOLD_CLASS = "border-2 border-ink bg-surface p-4 text-ink shadow-hard";
var STAT_TILE_CLASS = "border-2 border-ink bg-surface p-3 text-ink shadow-hard sm:p-5";
var BANNER_WARN_CLASS = "rounded border border-alert-line bg-alert-bg px-3 py-2 text-sm text-alert-ink";
var BANNER_DANGER_CLASS = "rounded border border-danger bg-danger-bg px-3 py-2 text-sm text-danger-ink";
var BANNER_SUCCESS_CLASS = "rounded border border-success-strong bg-success-bg px-3 py-2 text-sm text-success-ink";
var HERO_CLASS = "bg-pitch px-5 py-8 text-white sm:px-8";
var EYEBROW_CLASS = "text-xs font-bold uppercase tracking-[0.25em] text-volt";
var EYEBROW_DARK_CLASS = "text-xs font-bold uppercase tracking-[0.25em] text-volt-dark";
var PAGE_TITLE_CLASS = "text-lg font-semibold text-ink";
var PAGE_SUB_CLASS = "text-sm text-ink-soft";
var NAV_LINK_CLASS = `inline-flex min-h-11 items-center border-l-4 border-transparent px-3 text-sm font-bold tracking-wide text-white uppercase hover:text-volt aria-[current=page]:border-volt aria-[current=page]:text-volt md:border-b-2 md:border-l-0 ${FOCUS_RING_ON_DARK_CLASS}`;
var NAV_CTA_CLASS = `inline-flex min-h-11 items-center rounded bg-volt px-4 text-sm font-bold text-pitch aria-[current=page]:underline aria-[current=page]:underline-offset-4 ${FOCUS_RING_ON_DARK_CLASS}`;
var STAFF_PAGE_CLASS = "mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 text-ink sm:p-6";
var STAFF_PANEL_CLASS = "rounded border border-line bg-surface-muted p-3 text-ink";
var STAFF_ROW_CLASS = `flex min-h-11 w-full flex-col gap-1 rounded border border-line bg-surface p-3 text-left text-ink hover:bg-surface-muted ${FOCUS_RING_CLASS}`;
var STAFF_ROW_SELECTED_CLASS = `flex min-h-11 w-full flex-col gap-1 rounded border border-ink bg-surface-muted p-3 text-left text-ink ${FOCUS_RING_CLASS}`;
var STAFF_STAT_LABEL_CLASS = "text-xs font-medium text-ink-soft";
var STAFF_STAT_VALUE_CLASS = "text-sm font-medium text-ink";
var STAFF_DESTRUCTIVE_BUTTON_CLASS = `rounded bg-danger px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;
//#endregion
export { STAFF_PAGE_CLASS as A, PAGE_SUB_CLASS as C, SECONDARY_BUTTON_CLASS as D, PRIMARY_BUTTON_ON_DARK_CLASS as E, STAFF_STAT_VALUE_CLASS as F, STAT_TILE_CLASS as I, STAFF_ROW_CLASS as M, STAFF_ROW_SELECTED_CLASS as N, SELECTED_CHIP_CLASS as O, STAFF_STAT_LABEL_CLASS as P, NAV_LINK_CLASS as S, PRIMARY_BUTTON_CLASS as T, HINT_CLASS as _, BADGE_WARN_CLASS as a, LINK_CLASS as b, BANNER_WARN_CLASS as c, ERROR_CLASS as d, EYEBROW_CLASS as f, HERO_CLASS as g, FOCUS_RING_ON_DARK_CLASS as h, BADGE_SUCCESS_CLASS as i, STAFF_PANEL_CLASS as j, STAFF_DESTRUCTIVE_BUTTON_CLASS as k, CARD_BOLD_CLASS as l, FOCUS_RING_CLASS as m, BADGE_DANGER_CLASS as n, BANNER_DANGER_CLASS as o, EYEBROW_DARK_CLASS as p, BADGE_NEUTRAL_CLASS as r, BANNER_SUCCESS_CLASS as s, BADGE_BASE_CLASS as t, CARD_CLASS as u, INPUT_CLASS as v, PAGE_TITLE_CLASS as w, NAV_CTA_CLASS as x, LABEL_CLASS as y };

//# sourceMappingURL=ui-classes.js.map
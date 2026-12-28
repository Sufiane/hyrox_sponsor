export const FOCUS_RING_CLASS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark';
export const FOCUS_RING_ON_DARK_CLASS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt';

export const INPUT_CLASS = `rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink aria-[invalid=true]:border-danger ${FOCUS_RING_CLASS}`;
export const LABEL_CLASS = 'text-sm font-medium text-ink';
export const HINT_CLASS = 'text-xs text-ink-soft';
export const ERROR_CLASS = 'text-sm text-danger';
export const SUCCESS_CLASS = 'text-sm text-success-ink';

export const PRIMARY_BUTTON_CLASS = `rounded bg-pitch px-3 py-2 text-sm font-bold text-volt disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;
export const PRIMARY_BUTTON_ON_DARK_CLASS = `rounded bg-volt px-3 py-2 text-sm font-bold text-pitch disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_ON_DARK_CLASS}`;
export const SECONDARY_BUTTON_CLASS = `rounded border border-line-strong bg-surface px-3 py-1 text-sm font-medium text-ink disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;
export const SELECTED_CHIP_CLASS = 'min-h-8 rounded-full bg-pitch px-4 py-1 text-sm font-bold text-volt empty:hidden';

export const LINK_CLASS = `underline underline-offset-2 hover:text-volt-dark ${FOCUS_RING_CLASS}`;

export const BADGE_BASE_CLASS = 'rounded px-2 py-0.5 text-sm font-medium';
export const BADGE_NEUTRAL_CLASS = 'bg-surface-muted text-ink';
export const BADGE_WARN_CLASS = 'bg-alert-bg text-alert-ink';
export const BADGE_DANGER_CLASS = 'bg-danger-bg text-danger-ink';
export const BADGE_SUCCESS_CLASS = 'bg-success-bg text-success-ink';

export const CARD_CLASS = 'rounded border border-line bg-surface p-4 text-ink';
export const CARD_BOLD_CLASS = 'border-2 border-ink bg-surface p-4 text-ink shadow-hard';
export const STAT_TILE_CLASS = 'border-2 border-ink bg-surface p-3 text-ink shadow-hard sm:p-5';

export const BANNER_WARN_CLASS = 'rounded border border-alert-line bg-alert-bg px-3 py-2 text-sm text-alert-ink';
export const BANNER_DANGER_CLASS = 'rounded border border-danger bg-danger-bg px-3 py-2 text-sm text-danger-ink';
export const BANNER_SUCCESS_CLASS =
  'rounded border border-success-strong bg-success-bg px-3 py-2 text-sm text-success-ink';

export const HERO_CLASS = 'bg-pitch px-5 py-8 text-white sm:px-8';
export const EYEBROW_CLASS = 'text-xs font-bold uppercase tracking-[0.25em] text-volt';
export const EYEBROW_DARK_CLASS = 'text-xs font-bold uppercase tracking-[0.25em] text-volt-dark';

export const PAGE_TITLE_CLASS = 'text-lg font-semibold text-ink';
export const PAGE_SUB_CLASS = 'text-sm text-ink-soft';

export const TABLE_HEAD_CLASS = 'px-3 py-2 text-left text-sm font-medium text-ink';
export const TABLE_CELL_CLASS = 'px-3 py-2 text-ink';

export const NAV_LINK_CLASS = `inline-flex min-h-11 items-center border-l-4 border-transparent px-3 text-sm font-bold tracking-wide text-white uppercase hover:text-volt aria-[current=page]:border-volt aria-[current=page]:text-volt md:border-b-2 md:border-l-0 ${FOCUS_RING_ON_DARK_CLASS}`;
export const NAV_CTA_CLASS = `inline-flex min-h-11 items-center rounded bg-volt px-4 text-sm font-bold text-pitch aria-[current=page]:underline aria-[current=page]:underline-offset-4 ${FOCUS_RING_ON_DARK_CLASS}`;

export const STAFF_PAGE_CLASS = 'mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 text-ink sm:p-6';
export const STAFF_PANEL_CLASS = 'rounded border border-line bg-surface-muted p-3 text-ink';
export const STAFF_ROW_CLASS = `flex min-h-11 w-full flex-col gap-1 rounded border border-line bg-surface p-3 text-left text-ink hover:bg-surface-muted ${FOCUS_RING_CLASS}`;
export const STAFF_ROW_SELECTED_CLASS = `flex min-h-11 w-full flex-col gap-1 rounded border border-ink bg-surface-muted p-3 text-left text-ink ${FOCUS_RING_CLASS}`;
export const STAFF_STAT_LABEL_CLASS = 'text-xs font-medium text-ink-soft';
export const STAFF_STAT_VALUE_CLASS = 'text-sm font-medium text-ink';
export const STAFF_DESTRUCTIVE_BUTTON_CLASS = `rounded bg-danger px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`;

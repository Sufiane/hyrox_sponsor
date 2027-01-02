import { INPUT_CLASS, PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../ui/ui-classes.ts';

// Re-exported so existing auth imports keep working; tokens live in lib/ui/ui-classes.ts.
export { ERROR_CLASS, FOCUS_RING_CLASS, HINT_CLASS, INPUT_CLASS, LABEL_CLASS } from '../ui/ui-classes.ts';
export { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS };

export const AUTH_INPUT_CLASS = `${INPUT_CLASS} min-h-11 text-base sm:text-sm`;
export const AUTH_PRIMARY_BUTTON_CLASS = `${PRIMARY_BUTTON_CLASS} min-h-11`;
export const AUTH_SECONDARY_BUTTON_CLASS = `${SECONDARY_BUTTON_CLASS} min-h-11`;

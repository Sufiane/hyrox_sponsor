import {
  BADGE_DANGER_CLASS,
  BADGE_NEUTRAL_CLASS,
  BADGE_SUCCESS_CLASS,
  BADGE_WARN_CLASS,
  BANNER_WARN_CLASS,
  CARD_BOLD_CLASS,
  CARD_CLASS,
  EYEBROW_DARK_CLASS,
  INPUT_CLASS,
  PRIMARY_BUTTON_CLASS,
  PRIMARY_BUTTON_ON_DARK_CLASS,
  SECONDARY_BUTTON_CLASS,
  STAFF_DESTRUCTIVE_BUTTON_CLASS,
  STAFF_PAGE_CLASS,
  STAFF_PANEL_CLASS,
  STAFF_ROW_CLASS,
  STAFF_ROW_SELECTED_CLASS,
  STAFF_STAT_LABEL_CLASS,
  STAFF_STAT_VALUE_CLASS,
  STAT_TILE_CLASS,
} from './ui-classes.ts';

describe('ui-classes tokens', () => {
  describe('when buttons are defined', () => {
    it('uses one pitch primary with volt text', () => {
      expect(PRIMARY_BUTTON_CLASS).toContain('bg-pitch');
      expect(PRIMARY_BUTTON_CLASS).toContain('text-volt');
      expect(PRIMARY_BUTTON_CLASS).toContain('outline-volt-dark');
    });

    it('inverts the primary on dark surfaces', () => {
      expect(PRIMARY_BUTTON_ON_DARK_CLASS).toContain('bg-volt');
      expect(PRIMARY_BUTTON_ON_DARK_CLASS).toContain('text-pitch');
      expect(PRIMARY_BUTTON_ON_DARK_CLASS).toContain('outline-volt');
    });

    it('keeps the secondary on the light surface with a strong line', () => {
      expect(SECONDARY_BUTTON_CLASS).toContain('bg-surface');
      expect(SECONDARY_BUTTON_CLASS).toContain('border-line-strong');
      expect(SECONDARY_BUTTON_CLASS).toContain('text-ink');
    });
  });

  describe('when badges and banners are defined', () => {
    it('maps each status to its AA surface pair', () => {
      expect(BADGE_NEUTRAL_CLASS).toBe('bg-surface-muted text-ink');
      expect(BADGE_WARN_CLASS).toBe('bg-alert-bg text-alert-ink');
      expect(BADGE_DANGER_CLASS).toBe('bg-danger-bg text-danger-ink');
      expect(BADGE_SUCCESS_CLASS).toBe('bg-success-bg text-success-ink');
      expect(BANNER_WARN_CLASS).toContain('border-alert-line');
    });
  });

  describe('when cards and fields are defined', () => {
    it('separates calm cards from bold stat tiles', () => {
      expect(CARD_CLASS).toContain('border-line');
      expect(CARD_BOLD_CLASS).toContain('shadow-hard');
      expect(STAT_TILE_CLASS).toContain('border-ink');
      expect(STAT_TILE_CLASS).toContain('shadow-hard');
    });

    it('gives inputs a strong line, ink text and danger invalid state', () => {
      expect(INPUT_CLASS).toContain('border-line-strong');
      expect(INPUT_CLASS).toContain('text-ink');
      expect(INPUT_CLASS).toContain('aria-[invalid=true]:border-danger');
    });

    it('keeps eyebrow text AA on light surfaces', () => {
      expect(EYEBROW_DARK_CLASS).toContain('text-volt-dark');
    });
  });

  describe('when staff tokens are defined', () => {
    const staffTokens = {
      STAFF_PAGE_CLASS,
      STAFF_PANEL_CLASS,
      STAFF_ROW_CLASS,
      STAFF_ROW_SELECTED_CLASS,
      STAFF_STAT_LABEL_CLASS,
      STAFF_STAT_VALUE_CLASS,
    };

    it.each(Object.entries(staffTokens))('keeps %s calm with no hard shadow or volt fill', (_name, token) => {
      expect(token).not.toContain('shadow-hard');
      expect(token).not.toMatch(/(bg|text|border)-volt/);
    });

    it.each([
      ['STAFF_ROW_CLASS', STAFF_ROW_CLASS],
      ['STAFF_ROW_SELECTED_CLASS', STAFF_ROW_SELECTED_CLASS],
    ])('gives %s the focus ring and a tap target', (_name, token) => {
      expect(token).toContain('outline-volt-dark');
      expect(token).toContain('min-h-11');
    });

    it('keeps the destructive button red with white text and the focus ring', () => {
      expect(STAFF_DESTRUCTIVE_BUTTON_CLASS).toContain('bg-danger');
      expect(STAFF_DESTRUCTIVE_BUTTON_CLASS).toContain('text-white');
      expect(STAFF_DESTRUCTIVE_BUTTON_CLASS).toContain('outline-volt-dark');
    });

    it('widens the page past the default column', () => {
      expect(STAFF_PAGE_CLASS).toContain('max-w-7xl');
    });

    it('marks the selected row with the strong ink border', () => {
      expect(STAFF_ROW_SELECTED_CLASS).toContain('border-ink');
    });
  });
});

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
});

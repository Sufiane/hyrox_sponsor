import { ResendCooldown } from './resend-cooldown.svelte.ts';

describe('createResendCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when not started', () => {
    it('reports zero seconds', () => {
      expect(new ResendCooldown().seconds).toBe(0);
    });
  });

  describe('when started', () => {
    it('counts down to zero', () => {
      const cooldown = new ResendCooldown(3);

      cooldown.start();
      expect(cooldown.seconds).toBe(3);

      vi.advanceTimersByTime(2000);
      expect(cooldown.seconds).toBe(1);

      vi.advanceTimersByTime(5000);
      expect(cooldown.seconds).toBe(0);
    });
  });

  describe('when stopped', () => {
    it('stops counting', () => {
      const cooldown = new ResendCooldown(3);

      cooldown.start();
      cooldown.stop();
      vi.advanceTimersByTime(2000);

      expect(cooldown.seconds).toBe(3);
    });
  });

  describe('when restarted while running', () => {
    it('resets the countdown', () => {
      const cooldown = new ResendCooldown(3);

      cooldown.start();
      vi.advanceTimersByTime(2000);
      cooldown.start();

      expect(cooldown.seconds).toBe(3);

      vi.advanceTimersByTime(1000);
      expect(cooldown.seconds).toBe(2);
    });
  });
});

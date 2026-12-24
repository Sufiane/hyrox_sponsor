import { FrameProbe, PROBE_FRAMES } from './frame-probe.ts';

function feed(probe: FrameProbe, deltaMs: number): void {
  for (let i = 0; i < PROBE_FRAMES; i += 1) {
    probe.record(deltaMs);
  }
}

describe('FrameProbe', () => {
  describe('before enough frames', () => {
    it('is incomplete and not too slow', () => {
      const probe = new FrameProbe();
      probe.record(200);

      expect(probe.isComplete()).toBe(false);
      expect(probe.isTooSlow()).toBe(false);
      expect(probe.averageFps()).toBeNull();
    });
  });

  describe('when frames arrive at 60 fps', () => {
    it('is not too slow', () => {
      const probe = new FrameProbe();
      feed(probe, 1000 / 60);

      expect(probe.isComplete()).toBe(true);
      expect(probe.averageFps()).toBeCloseTo(60);
      expect(probe.isTooSlow()).toBe(false);
    });
  });

  describe('when frames arrive at 10 fps', () => {
    it('is too slow', () => {
      const probe = new FrameProbe();
      feed(probe, 100);

      expect(probe.averageFps()).toBeCloseTo(10);
      expect(probe.isTooSlow()).toBe(true);
    });
  });
});

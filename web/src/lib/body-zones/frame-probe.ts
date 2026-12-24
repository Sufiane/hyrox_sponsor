export const MIN_ACCEPTABLE_FPS = 20;
export const PROBE_FRAMES = 90;
const WARMUP_FRAMES = 15;

export class FrameProbe {
  private frames = 0;
  private totalMs = 0;

  record(deltaMs: number): void {
    this.frames += 1;

    if (this.frames > WARMUP_FRAMES) {
      this.totalMs += deltaMs;
    }
  }

  isComplete(): boolean {
    return this.frames >= PROBE_FRAMES;
  }

  averageFps(): number | null {
    const measured = this.frames - WARMUP_FRAMES;

    if (measured <= 0 || this.totalMs <= 0) {
      return null;
    }

    return (measured * 1000) / this.totalMs;
  }

  isTooSlow(): boolean {
    const fps = this.averageFps();

    return this.isComplete() && fps != null && fps < MIN_ACCEPTABLE_FPS;
  }
}

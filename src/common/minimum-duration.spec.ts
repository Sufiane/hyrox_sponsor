import { withMinimumDuration } from './minimum-duration';

describe('withMinimumDuration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when the work finishes before the minimum', () => {
    it('resolves only after the minimum elapsed', async () => {
      let settled = false;
      const promise = withMinimumDuration(400, async () => 'done').then((value) => {
        settled = true;

        return value;
      });

      await vi.advanceTimersByTimeAsync(399);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await expect(promise).resolves.toBe('done');
    });
  });

  describe('when the work takes longer than the minimum', () => {
    it('adds no extra delay', async () => {
      const promise = withMinimumDuration(
        100,
        () => new Promise<string>((resolve) => setTimeout(() => resolve('slow'), 300)),
      );

      await vi.advanceTimersByTimeAsync(300);
      await expect(promise).resolves.toBe('slow');
    });
  });
});

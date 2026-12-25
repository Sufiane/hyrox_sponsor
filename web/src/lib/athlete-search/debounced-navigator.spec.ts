import { DebouncedNavigator } from './debounced-navigator.ts';

describe('DebouncedNavigator', () => {
  let navigate: ReturnType<typeof vi.fn<(value: string) => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    navigate = vi.fn<(value: string) => void>();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when pushes arrive rapidly', () => {
    it('navigates once with the last trimmed value', () => {
      const navigator = new DebouncedNavigator(350, navigate);

      navigator.push('s');
      vi.advanceTimersByTime(200);
      navigator.push('sa');
      vi.advanceTimersByTime(200);
      navigator.push(' sam ');
      vi.advanceTimersByTime(349);

      expect(navigate).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);

      expect(navigate).toHaveBeenCalledExactlyOnceWith('sam');
    });
  });

  describe('when cancelled before the delay', () => {
    it('never navigates', () => {
      const navigator = new DebouncedNavigator(350, navigate);

      navigator.push('sam');
      navigator.cancel();
      vi.advanceTimersByTime(1000);

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('when the value equals the last navigated one', () => {
    it('does nothing', () => {
      const navigator = new DebouncedNavigator(350, navigate, 'sam');

      navigator.push('  sam');
      vi.advanceTimersByTime(1000);

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('when a distinct value follows a fired one', () => {
    it('navigates again', () => {
      const navigator = new DebouncedNavigator(350, navigate);

      navigator.push('sam');
      vi.advanceTimersByTime(350);
      navigator.push('sami');
      vi.advanceTimersByTime(350);

      expect(navigate).toHaveBeenNthCalledWith(2, 'sami');
    });
  });
});

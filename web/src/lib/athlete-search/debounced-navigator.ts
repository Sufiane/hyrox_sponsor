export class DebouncedNavigator {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly delayMs: number,
    private readonly navigate: (value: string) => void,
    private lastNavigated: string = '',
  ) {}

  push(value: string): void {
    this.cancel();
    this.timer = setTimeout(() => {
      const trimmed = value.trim();

      this.timer = null;

      if (trimmed !== this.lastNavigated) {
        this.lastNavigated = trimmed;
        this.navigate(trimmed);
      }
    }, this.delayMs);
  }

  cancel(): void {
    if (this.timer != null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

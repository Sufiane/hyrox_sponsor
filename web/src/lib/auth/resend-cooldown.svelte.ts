export const RESEND_COOLDOWN_SECONDS = 60;

export class ResendCooldown {
  seconds = $state(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly durationSeconds: number = RESEND_COOLDOWN_SECONDS) {}

  start(): void {
    this.stop();
    this.seconds = this.durationSeconds;
    this.timer = setInterval(() => {
      this.seconds -= 1;

      if (this.seconds <= 0) {
        this.seconds = 0;
        this.stop();
      }
    }, 1000);
  }

  stop(): void {
    if (this.timer != null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

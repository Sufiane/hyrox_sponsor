import { AlertSink } from './alert-sink';

export class NoopAlertSink extends AlertSink {
  async send(): Promise<void> {
    return;
  }
}

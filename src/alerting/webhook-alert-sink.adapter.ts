import { AlertSink, type AlertMessage } from './alert-sink';

function prefix(alert: AlertMessage): string {
  if (alert.kind === 'recovered') {
    return ':white_check_mark: [recovered]';
  }

  const label = alert.severity === 'error' ? ':rotating_light: [error]' : ':warning: [warn]';

  return alert.kind === 'reminder' ? `${label} reminder:` : label;
}

export class WebhookAlertSink extends AlertSink {
  constructor(
    private readonly url: string,
    private readonly timeoutMillis: number,
  ) {
    super();
  }

  async send(alert: AlertMessage): Promise<void> {
    let response: Response;

    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: `${prefix(alert)} ${alert.text}` }),
        signal: AbortSignal.timeout(this.timeoutMillis),
      });
    } catch (error) {
      throw new Error(`alert_webhook_failed error=${error instanceof Error ? error.name : 'unknown'}`);
    }

    if (!response.ok) {
      throw new Error(`alert_webhook_failed status=${response.status}`);
    }
  }
}

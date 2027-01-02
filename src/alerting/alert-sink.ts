export type AlertKind = 'firing' | 'reminder' | 'recovered';
export type AlertSeverity = 'error' | 'warn';
export type AlertMessage = { kind: AlertKind; severity: AlertSeverity; code: string; text: string };
export type AlertCandidate = { code: string; severity: AlertSeverity; text: string };

export abstract class AlertSink {
  abstract send(alert: AlertMessage): Promise<void>;
}

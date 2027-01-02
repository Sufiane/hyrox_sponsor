export type ErrorContext = { route?: string };

export abstract class ErrorReporter {
  abstract capture(exception: unknown, context?: ErrorContext): void;
}
